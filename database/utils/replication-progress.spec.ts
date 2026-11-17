import { describe, expect, it } from "vitest";
import {
    advanceTelemetry,
    buildLiveView,
    createTelemetry,
    deriveStage,
    emptyStats,
    formatDuration,
    formatMissionClock,
    formatRate,
    packetDensity,
    shortSeq,
    STALL_AFTER_MS,
} from "#database/utils/replication-progress";

const T0 = Date.parse("2026-11-17T10:00:00Z");
const start = (expectedWrites: number | null = 100) =>
    createTelemetry({ dbName: "rs--content", direction: "down", requestedAt: T0, expectedWrites });

const running = (docsWritten: number, extra: Record<string, unknown> = {}) => ({
    state: "running",
    startTime: "2026-11-17T10:00:01Z",
    stats: { docsWritten, docsRead: docsWritten, revisionsChecked: docsWritten, changesPending: 100 - docsWritten, ...extra },
});

describe("deriveStage", () => {
    it("maps states to the stepper", () => {
        const stats = emptyStats();
        expect(deriveStage("initializing", stats, 10, false)).toBe("preparing");
        expect(deriveStage("running", stats, 10, false)).toBe("preparing");
        expect(deriveStage("running", { ...stats, docsWritten: 3, changesPending: 7 }, 10, false)).toBe("transferring");
        expect(deriveStage("running", { ...stats, docsWritten: 10, changesPending: 0 }, 10, false)).toBe("finalizing");
        expect(deriveStage("completed", stats, 10, false)).toBe("complete");
        expect(deriveStage("running", stats, 10, true)).toBe("failed");
        expect(deriveStage("failed", stats, 10, false)).toBe("failed");
    });
});

describe("advanceTelemetry", () => {
    it("logs the run and computes a smoothed rate", () => {
        let telemetry = start();
        telemetry = advanceTelemetry(telemetry, { state: "initializing", startTime: "2026-11-17T10:00:01Z" }, T0 + 1000);
        telemetry = advanceTelemetry(telemetry, running(20), T0 + 3000);
        telemetry = advanceTelemetry(telemetry, running(40, { checkpointedSourceSeq: "40-g1AAA" }), T0 + 5000);

        expect(telemetry.stage).toBe("transferring");
        expect(telemetry.stats.docsWritten).toBe(40);
        // 20 docs/2s twice -> 10 docs/s
        expect(telemetry.rate).toBeCloseTo(10, 5);
        const texts = telemetry.log.map((entry) => entry.text);
        expect(texts).toContain("Link established, data flowing");
        expect(texts).toContain("+20 docs written (40 total)");
        expect(texts).toContain("Checkpoint saved at source seq 40");

        const view = buildLiveView(telemetry, T0 + 5000);
        expect(view.progress).toBeCloseTo(0.4);
        expect(view.remaining).toBe(60);
        expect(view.etaSeconds).toBe(6);
        expect(view.elapsedMs).toBe(5000);
    });

    it("ignores the previous run's completed result", () => {
        const telemetry = advanceTelemetry(
            start(),
            { state: "completed", startTime: "2026-11-17T09:00:00Z", stats: { docsWritten: 999 } },
            T0 + 500,
        );
        expect(telemetry.stage).toBe("preparing");
        expect(telemetry.stats.docsWritten).toBe(0);
    });

    it("never lets counters go backwards", () => {
        let telemetry = advanceTelemetry(start(), running(50), T0 + 2000);
        telemetry = advanceTelemetry(telemetry, running(10), T0 + 4000);
        expect(telemetry.stats.docsWritten).toBe(50);
    });

    it("records failures and errors", () => {
        let telemetry = advanceTelemetry(start(), running(5, { docWriteFailures: 2 }), T0 + 2000);
        telemetry = advanceTelemetry(
            telemetry,
            { state: "failed", startTime: "2026-11-17T10:00:01Z", error: "db_not_found: could not open target" },
            T0 + 4000,
        );
        expect(telemetry.stage).toBe("failed");
        expect(telemetry.log.some((entry) => entry.tone === "bad" && entry.text.includes("write failure"))).toBe(true);
        expect(telemetry.log.at(-1)?.text).toBe("db_not_found: could not open target");
    });

    it("completes with a summary and full progress", () => {
        let telemetry = advanceTelemetry(start(), running(60), T0 + 2000);
        telemetry = advanceTelemetry(
            telemetry,
            { state: "completed", startTime: "2026-11-17T10:00:01Z", stats: { docsWritten: 100, changesPending: 0 } },
            T0 + 12_000,
        );
        expect(telemetry.stage).toBe("complete");
        expect(telemetry.completedAt).toBe(T0 + 12_000);
        expect(telemetry.log.at(-1)?.text).toBe("Transmission complete: 100 docs in 12s");
        const view = buildLiveView(telemetry, T0 + 60_000);
        expect(view.progress).toBe(1);
        expect(view.elapsedMs).toBe(12_000);
        expect(view.etaSeconds).toBeNull();
    });

    it("returns the same object without a status", () => {
        const telemetry = start();
        expect(advanceTelemetry(telemetry, null, T0)).toBe(telemetry);
    });
});

describe("buildLiveView", () => {
    it("falls back to the change feed when the preflight count is unknown", () => {
        const telemetry = advanceTelemetry(start(null), running(30, { revisionsChecked: 30, changesPending: 90 }), T0 + 2000);
        expect(buildLiveView(telemetry, T0 + 2000).progress).toBeCloseTo(0.25);
    });

    it("caps progress below 100% until the job completes", () => {
        const telemetry = advanceTelemetry(start(10), running(15, { changesPending: 3 }), T0 + 2000);
        expect(buildLiveView(telemetry, T0 + 2000).progress).toBe(0.99);
    });

    it("flags a stalled run", () => {
        const telemetry = advanceTelemetry(start(), running(10), T0 + 2000);
        expect(buildLiveView(telemetry, T0 + 2000 + STALL_AFTER_MS - 1).stalled).toBe(false);
        expect(buildLiveView(telemetry, T0 + 2001 + STALL_AFTER_MS).stalled).toBe(true);
    });
});

describe("formatting", () => {
    it("formats durations and clocks", () => {
        expect(formatDuration(4200)).toBe("4s");
        expect(formatDuration(184_000)).toBe("3m 04s");
        expect(formatDuration(3_720_000)).toBe("1h 02m");
        expect(formatMissionClock(12_500)).toBe("T+00:12");
        expect(formatMissionClock(3_723_000)).toBe("T+1:02:03");
    });

    it("formats rates and sequences", () => {
        expect(formatRate(null)).toBe("–");
        expect(formatRate(0.42)).toBe("0.4");
        expect(formatRate(12.6)).toBe("13");
        expect(formatRate(1520)).toBe("1.5k");
        expect(shortSeq("2364-g1AAAA")).toBe("2364");
        expect(shortSeq(null)).toBeNull();
    });

    it("scales packet density with throughput", () => {
        expect(packetDensity(null, "complete")).toBe(0);
        expect(packetDensity(10, "transferring")).toBeGreaterThan(packetDensity(1, "transferring"));
        expect(packetDensity(1e9, "transferring")).toBe(9);
    });
});
