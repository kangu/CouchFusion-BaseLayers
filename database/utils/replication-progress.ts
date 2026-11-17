/**
 * Pure logic for the live replication view: folds successive `replication-status` answers
 * into telemetry (stage, counters, throughput, ETA, activity log). No timers or I/O here;
 * the page calls `advanceTelemetry` after every poll and `buildLiveView` when rendering.
 */

export type LiveDirection = "down" | "up";
export type LiveStage = "preparing" | "transferring" | "finalizing" | "complete" | "failed";
/** What the satellite scene shows (preflight + live states). */
export type SatellitePhase = "scanning" | "ready" | "blocked" | "running" | "stalled" | "failed" | "complete";

/** Counters CouchDB reports for a replication job (`_scheduler/docs` info / `_active_tasks`). */
export interface ReplicationStats {
    docsRead: number;
    docsWritten: number;
    docWriteFailures: number;
    /** Changes left in the source feed; null when CouchDB does not know yet. */
    changesPending: number | null;
    revisionsChecked: number;
    missingRevisionsFound: number;
    checkpointedSourceSeq: string | null;
}

/** The parts of a `replication-status` answer the live view reads. */
export interface ReplicationStatusLike {
    state?: string;
    error?: string | null;
    warning?: string | null;
    stats?: Partial<ReplicationStats> | null;
    /** ISO time the current job started (scheduler). Used to ignore a previous run's result. */
    startTime?: string | null;
}

export interface TelemetryLogEntry {
    at: number;
    tone: "info" | "good" | "warn" | "bad";
    text: string;
}

export interface ReplicationTelemetry {
    dbName: string;
    direction: LiveDirection;
    /** When the user confirmed (ms). */
    requestedAt: number;
    /** Writes the preflight expected (null when unknown). Drives the percentage. */
    expectedWrites: number | null;
    state: string;
    stage: LiveStage;
    stats: ReplicationStats;
    error: string | null;
    warning: string | null;
    /** Smoothed docs written per second. */
    rate: number | null;
    lastSampleAt: number | null;
    /** Last time anything moved (stats or state). Used for the stalled check. */
    lastProgressAt: number;
    completedAt: number | null;
    log: TelemetryLogEntry[];
}

export interface LiveView {
    stage: LiveStage;
    /** 0..1, or null while it cannot be estimated. */
    progress: number | null;
    etaSeconds: number | null;
    rate: number | null;
    elapsedMs: number;
    stalled: boolean;
    remaining: number | null;
}

/** No movement for this long while preparing/transferring counts as stalled. */
export const STALL_AFTER_MS = 45_000;
export const TELEMETRY_LOG_LIMIT = 40;
/** A finished job whose start is this much older than the request belongs to an earlier run. */
const STALE_RESULT_SLACK_MS = 5_000;
const RATE_SMOOTHING = 0.45;

export const emptyStats = (): ReplicationStats => ({
    docsRead: 0,
    docsWritten: 0,
    docWriteFailures: 0,
    changesPending: null,
    revisionsChecked: 0,
    missingRevisionsFound: 0,
    checkpointedSourceSeq: null,
});

const toCount = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

export const normalizeStats = (stats: Partial<ReplicationStats> | null | undefined): ReplicationStats => ({
    docsRead: toCount(stats?.docsRead),
    docsWritten: toCount(stats?.docsWritten),
    docWriteFailures: toCount(stats?.docWriteFailures),
    changesPending:
        typeof stats?.changesPending === "number" && Number.isFinite(stats.changesPending)
            ? Math.max(0, stats.changesPending)
            : null,
    revisionsChecked: toCount(stats?.revisionsChecked),
    missingRevisionsFound: toCount(stats?.missingRevisionsFound),
    checkpointedSourceSeq:
        typeof stats?.checkpointedSourceSeq === "string" && stats.checkpointedSourceSeq
            ? stats.checkpointedSourceSeq
            : null,
});

/** "2364-g1AAAA…" -> "2364" (the readable part of a CouchDB sequence). */
export const shortSeq = (seq: string | null | undefined): string | null => {
    if (!seq) return null;
    const match = /^\d+/.exec(seq);
    return match ? match[0] : seq.slice(0, 10);
};

export const createTelemetry = (input: {
    dbName: string;
    direction: LiveDirection;
    requestedAt: number;
    expectedWrites?: number | null;
}): ReplicationTelemetry => ({
    dbName: input.dbName,
    direction: input.direction,
    requestedAt: input.requestedAt,
    expectedWrites:
        typeof input.expectedWrites === "number" && input.expectedWrites >= 0 ? input.expectedWrites : null,
    state: "starting",
    stage: "preparing",
    stats: emptyStats(),
    error: null,
    warning: null,
    rate: null,
    lastSampleAt: null,
    lastProgressAt: input.requestedAt,
    completedAt: null,
    log: [
        {
            at: input.requestedAt,
            tone: "info",
            text: input.direction === "down" ? "Downlink requested: remote → local" : "Uplink requested: local → remote",
        },
    ],
});

/** Maps a job state + counters to the stepper stage. */
export const deriveStage = (
    state: string,
    stats: ReplicationStats,
    expectedWrites: number | null,
    hasError: boolean,
): LiveStage => {
    if (hasError || state === "failed" || state === "error") return "failed";
    if (state === "completed") return "complete";
    if (state === "running" || state === "crashing") {
        const moved = stats.docsWritten > 0 || stats.revisionsChecked > 0 || stats.docsRead > 0;
        if (!moved) return "preparing";
        const caughtUp =
            stats.changesPending === 0 &&
            (expectedWrites == null || stats.docsWritten + stats.docWriteFailures >= expectedWrites);
        return caughtUp ? "finalizing" : "transferring";
    }
    return "preparing";
};

const STATE_LABELS: Record<string, string> = {
    starting: "Creating the replication job",
    initializing: "Job initializing, opening both databases",
    pending: "Job queued by the scheduler",
    running: "Link established, data flowing",
    crashing: "Job hit an error and is retrying",
    completed: "Job completed",
    failed: "Job failed",
    error: "Job failed",
    not_found: "Job document not found yet",
};

const pushLog = (log: TelemetryLogEntry[], entry: TelemetryLogEntry): TelemetryLogEntry[] => {
    const next = [...log, entry];
    return next.length > TELEMETRY_LOG_LIMIT ? next.slice(next.length - TELEMETRY_LOG_LIMIT) : next;
};

const fmt = (value: number) => value.toLocaleString("en-US");

/**
 * Folds one status answer into the telemetry. Returns a new object (the input is not changed).
 * A finished result whose job started well before `requestedAt` is ignored: right after the
 * `_replicator` doc is replaced the scheduler can still report the previous run.
 */
export const advanceTelemetry = (
    previous: ReplicationTelemetry,
    status: ReplicationStatusLike | null | undefined,
    now: number,
): ReplicationTelemetry => {
    if (!status) return previous;

    let state = typeof status.state === "string" && status.state ? status.state : previous.state;
    const startedAt = status.startTime ? Date.parse(status.startTime) : Number.NaN;
    const isStale =
        Number.isFinite(startedAt) &&
        startedAt < previous.requestedAt - STALE_RESULT_SLACK_MS &&
        (state === "completed" || state === "failed" || state === "error");
    if (isStale || (state === "not_found" && previous.stage === "preparing")) {
        state = previous.state === "starting" || previous.state === "not_found" ? previous.state : "pending";
    }

    const stats = isStale ? previous.stats : normalizeStats(status.stats ?? previous.stats);
    // Counters never go backwards within one run; a lower value means a stale or partial answer.
    const merged: ReplicationStats = {
        ...stats,
        docsRead: Math.max(stats.docsRead, previous.stats.docsRead),
        docsWritten: Math.max(stats.docsWritten, previous.stats.docsWritten),
        docWriteFailures: Math.max(stats.docWriteFailures, previous.stats.docWriteFailures),
        revisionsChecked: Math.max(stats.revisionsChecked, previous.stats.revisionsChecked),
        missingRevisionsFound: Math.max(stats.missingRevisionsFound, previous.stats.missingRevisionsFound),
        checkpointedSourceSeq: stats.checkpointedSourceSeq ?? previous.stats.checkpointedSourceSeq,
    };

    const error = isStale ? null : status.error ?? null;
    const warning = isStale ? null : status.warning ?? null;
    const stage = deriveStage(state, merged, previous.expectedWrites, Boolean(error));
    let log = previous.log;

    if (state !== previous.state && STATE_LABELS[state]) {
        log = pushLog(log, {
            at: now,
            tone: state === "crashing" ? "warn" : state === "failed" || state === "error" ? "bad" : "info",
            text: STATE_LABELS[state]!,
        });
    }

    const writtenDelta = merged.docsWritten - previous.stats.docsWritten;
    if (writtenDelta > 0) {
        log = pushLog(log, {
            at: now,
            tone: "info",
            text: `+${fmt(writtenDelta)} doc${writtenDelta === 1 ? "" : "s"} written (${fmt(merged.docsWritten)} total)`,
        });
    }

    const failureDelta = merged.docWriteFailures - previous.stats.docWriteFailures;
    if (failureDelta > 0) {
        log = pushLog(log, {
            at: now,
            tone: "bad",
            text: `${fmt(failureDelta)} write failure${failureDelta === 1 ? "" : "s"} (rejected by the target)`,
        });
    }

    const previousSeq = shortSeq(previous.stats.checkpointedSourceSeq);
    const nextSeq = shortSeq(merged.checkpointedSourceSeq);
    if (nextSeq && nextSeq !== previousSeq && !isStale) {
        log = pushLog(log, { at: now, tone: "info", text: `Checkpoint saved at source seq ${nextSeq}` });
    }

    if (error && error !== previous.error) {
        log = pushLog(log, { at: now, tone: "bad", text: error });
    } else if (warning && warning !== previous.warning) {
        log = pushLog(log, { at: now, tone: "warn", text: warning });
    }

    // Throughput: smoothed docs written per second between polls.
    let rate = previous.rate;
    if (previous.lastSampleAt != null) {
        const seconds = (now - previous.lastSampleAt) / 1000;
        if (seconds >= 0.5) {
            const instant = Math.max(0, writtenDelta) / seconds;
            rate = rate == null ? instant : rate + RATE_SMOOTHING * (instant - rate);
        }
    }

    const moved =
        writtenDelta > 0 ||
        failureDelta > 0 ||
        merged.revisionsChecked !== previous.stats.revisionsChecked ||
        merged.docsRead !== previous.stats.docsRead ||
        state !== previous.state;

    const completedAt = stage === "complete" ? previous.completedAt ?? now : null;
    if (stage === "complete" && previous.stage !== "complete") {
        const seconds = Math.max(1, Math.round((now - previous.requestedAt) / 1000));
        log = pushLog(log, {
            at: now,
            tone: merged.docWriteFailures > 0 ? "warn" : "good",
            text: `Transmission complete: ${fmt(merged.docsWritten)} docs in ${formatDuration(seconds * 1000)}`,
        });
    }

    return {
        ...previous,
        state,
        stage,
        stats: merged,
        error,
        warning,
        rate,
        lastSampleAt: now,
        lastProgressAt: moved ? now : previous.lastProgressAt,
        completedAt,
        log,
    };
};

/** Numbers the live view shows, computed for `now`. */
export const buildLiveView = (telemetry: ReplicationTelemetry, now: number): LiveView => {
    const { stats, expectedWrites, stage } = telemetry;
    const done = stats.docsWritten + stats.docWriteFailures;

    let progress: number | null = null;
    let remaining: number | null = null;
    if (stage === "complete") {
        progress = 1;
        remaining = 0;
    } else if (expectedWrites != null && expectedWrites > 0) {
        progress = Math.min(0.99, done / expectedWrites);
        remaining = Math.max(0, expectedWrites - done);
    } else if (stats.changesPending != null && stats.revisionsChecked > 0) {
        progress = Math.min(0.99, stats.revisionsChecked / (stats.revisionsChecked + stats.changesPending));
        remaining = stats.changesPending;
    } else if (stage === "finalizing") {
        progress = 0.99;
    }
    if (stage === "preparing" && progress == null) progress = 0;

    const rate = telemetry.rate;
    const etaSeconds =
        stage === "transferring" && remaining != null && remaining > 0 && rate != null && rate > 0.05
            ? Math.ceil(remaining / rate)
            : null;

    const end = telemetry.completedAt ?? now;
    const stalled =
        (stage === "preparing" || stage === "transferring") && now - telemetry.lastProgressAt > STALL_AFTER_MS;

    return {
        stage,
        progress,
        etaSeconds,
        rate,
        elapsedMs: Math.max(0, end - telemetry.requestedAt),
        stalled,
        remaining,
    };
};

/** 4_200 -> "4s", 184_000 -> "3m 04s", 3_720_000 -> "1h 02m". */
export const formatDuration = (ms: number): string => {
    const total = Math.max(0, Math.round(ms / 1000));
    if (total < 60) return `${total}s`;
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
};

/** Mission clock: "T+00:12", "T+1:02:03". */
export const formatMissionClock = (ms: number): string => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");
    return hours ? `T+${hours}:${mm}:${ss}` : `T+${mm}:${ss}`;
};

/** 0.4 -> "0.4", 12.34 -> "12", 1520 -> "1.5k". */
export const formatRate = (rate: number | null): string => {
    if (rate == null || !Number.isFinite(rate)) return "–";
    if (rate >= 1000) return `${(rate / 1000).toFixed(1)}k`;
    if (rate >= 10) return Math.round(rate).toString();
    return rate.toFixed(1);
};

/**
 * Packets per second for the satellite animation: grows with throughput on a log scale so
 * 5 docs/s and 5,000 docs/s both look alive without flooding the link.
 */
export const packetDensity = (rate: number | null, stage: LiveStage): number => {
    if (stage === "complete" || stage === "failed") return 0;
    if (stage === "preparing") return 0.6;
    const base = rate == null || rate <= 0 ? 0.8 : 1.2 + Math.log10(1 + rate) * 2.2;
    return Math.min(9, base);
};
