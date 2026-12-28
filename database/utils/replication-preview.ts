/**
 * Pure logic for the Data Sync replication preflight ("what will this replication do?").
 *
 * The server route (`server/api/datasync/replicate-preview.post.ts`) does the I/O against
 * CouchDB and feeds the raw answers in here, so everything that decides counts, conflicts,
 * warnings and the verdict can be unit tested without a database.
 *
 * Inputs come from CouchDB 3.x APIs that never return document bodies:
 * - `GET /db/_changes?style=all_docs`: one row per doc with every leaf revision
 *   (winner first) and `deleted` for a deleted winner.
 * - `POST /db/_revs_diff`: which of the given revisions a database does not know at all
 *   (it checks the whole revision tree, not only the leaves).
 *
 * Asking `_revs_diff` in both directions tells the three cases apart for a doc on both sides:
 * - the target knows every source leaf: nothing to copy (identical, or the target is ahead);
 * - the source knows every target leaf: the target is a strict ancestor, a clean update;
 * - neither: both sides changed the doc separately, so the target gets a second branch,
 *   i.e. a conflict. CouchDB then picks the winner deterministically (live beats deleted,
 *   then the longer revision history, then the larger revision hash).
 */

export type ReplicationDirection = "down" | "up";
export type PreviewIssueLevel = "info" | "warning" | "blocker";
export type PreviewVerdictLevel = "safe" | "in-sync" | "review" | "blocked";

export interface PreviewIssue {
    /** Stable machine code, e.g. `conflicts`, `remote-unreachable`. */
    code: string;
    level: PreviewIssueLevel;
    title: string;
    detail?: string;
}

export interface DocLeaves {
    /** Winning revision (first entry of `_changes?style=all_docs`). */
    winner: string;
    /** Every leaf revision, winner included. */
    leaves: string[];
    /** True when the winning revision is a deletion. */
    deleted: boolean;
}

export type LeafMap = Map<string, DocLeaves>;

export interface ConflictForecast {
    id: string;
    sourceRev: string;
    targetRev: string;
    /** Which side's revision CouchDB will show as the winner after replication. */
    winner: "source" | "target";
}

export interface DocClassification {
    /** Live docs the target does not have yet. */
    newDocs: string[];
    /** Target holds an ancestor of the source revision: a clean fast-forward. */
    updated: string[];
    /** Source deleted a doc the target still has live (fast-forward to a tombstone). */
    deleted: string[];
    /** Both sides changed the doc separately; the target ends up with two branches. */
    conflicts: ConflictForecast[];
    /** Same leaves on both sides. */
    identical: number;
    /** Target already knows every source revision (or keeps its live version over a source tombstone). */
    targetAhead: string[];
    /** Live docs that exist only on the target; replication never touches them. */
    targetOnly: number;
    /** Deleted docs the target lacks: copied as tombstones, nothing visible changes. */
    tombstones: number;
}

export interface PreviewCounts {
    newDocs: number;
    updated: number;
    deleted: number;
    conflicts: number;
    identical: number;
    targetAhead: number;
    targetOnly: number;
    tombstones: number;
    existingTargetConflicts: number;
    sourceConflicts: number;
    designDocs: number;
    /** Docs whose visible state changes on the target (new + updated + deleted + conflicts). */
    totalToWrite: number;
    /** Best guess of CouchDB's `docs_written` for this run (also counts tombstones). */
    expectedWrites: number;
}

export interface PreviewDocList {
    total: number;
    ids: string[];
}

export interface PreviewVerdict {
    level: PreviewVerdictLevel;
    title: string;
    detail: string;
}

export type ConnectionFailureKind =
    | "unreachable"
    | "timeout"
    | "auth"
    | "http"
    | "blocked"
    | "config";

export interface ConnectionFailure {
    side: "remote" | "local";
    kind: ConnectionFailureKind;
    message: string;
}

/** The scheduler state of the `_replicator` docs this feature owns for one database. */
export interface ReplicationJobsSnapshot {
    /** `_scheduler/docs` state of `datasync-<direction>-<db>`, null when there is no such doc. */
    sameDirectionState: string | null;
    sameDirectionError?: string | null;
    oppositeDirectionState: string | null;
    /** An older `datasync-<db>` doc (pre-direction naming) still exists. */
    legacyDocExists: boolean;
}

export interface PreviewReportInput {
    dbName: string;
    direction: ReplicationDirection;
    /** Host label of the remote side, used in messages ("couch.example.com"). */
    remoteLabel: string;
    connectionFailure: ConnectionFailure | null;
    sourceExists: boolean;
    targetExists: boolean;
    classification: DocClassification | null;
    existingTargetConflicts: number;
    sourceConflicts: number;
    /** `_design/*` ids that this run will create, update, delete or put in conflict. */
    designDocsAffected: string[];
    /** Design doc ids on the target that define `validate_doc_update`. */
    targetValidators: string[];
    jobs: ReplicationJobsSnapshot;
    /** Some part of the analysis hit a cap and was not fully checked. */
    partial?: string | null;
}

export interface PreviewReport {
    verdict: PreviewVerdict;
    issues: PreviewIssue[];
    counts: PreviewCounts;
}

/** Above this many visible changes a run is flagged as large. */
export const LARGE_REPLICATION_THRESHOLD = 10_000;
/** How many ids each list in the preview response holds. */
export const PREVIEW_LIST_CAP = 200;
/** Scheduler states that mean a job is still going. */
export const ACTIVE_JOB_STATES = ["initializing", "running", "pending", "crashing"] as const;

const SYSTEM_DB_BLOCKLIST = new Set(["_replicator", "_global_changes"]);

/** "3-abc" -> 3; anything unparsable -> 0. */
export const revGeneration = (rev: string): number => {
    const value = Number.parseInt(rev.split("-", 1)[0] ?? "", 10);
    return Number.isFinite(value) ? value : 0;
};

/** Hash part of a revision ("3-abc" -> "abc"). */
const revHash = (rev: string): string => {
    const index = rev.indexOf("-");
    return index === -1 ? rev : rev.slice(index + 1);
};

/**
 * CouchDB's winner order for two leaves: live beats deleted, then the higher generation,
 * then the larger hash. Returns > 0 when `a` wins.
 */
export const compareRevWinner = (
    a: { rev: string; deleted: boolean },
    b: { rev: string; deleted: boolean },
): number => {
    if (a.deleted !== b.deleted) {
        return a.deleted ? -1 : 1;
    }
    const generation = revGeneration(a.rev) - revGeneration(b.rev);
    if (generation !== 0) {
        return generation;
    }
    const hashA = revHash(a.rev);
    const hashB = revHash(b.rev);
    return hashA === hashB ? 0 : hashA > hashB ? 1 : -1;
};

/** Rows of `_changes?style=all_docs` -> per-doc leaves. Rows without an id or revs are skipped. */
export const parseChangesFeed = (results: unknown): LeafMap => {
    const map: LeafMap = new Map();
    if (!Array.isArray(results)) {
        return map;
    }
    for (const row of results) {
        if (!row || typeof row !== "object") continue;
        const entry = row as { id?: unknown; changes?: unknown; deleted?: unknown };
        if (typeof entry.id !== "string" || !Array.isArray(entry.changes)) continue;
        const leaves = entry.changes
            .map((change) => (change && typeof change === "object" ? (change as { rev?: unknown }).rev : null))
            .filter((rev): rev is string => typeof rev === "string" && rev.length > 0);
        if (!leaves.length) continue;
        map.set(entry.id, {
            winner: leaves[0]!,
            leaves,
            deleted: entry.deleted === true,
        });
    }
    return map;
};

const sameLeafSet = (a: string[], b: string[]): boolean => {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((rev) => set.has(rev));
};

/** Ids present on both sides whose leaf sets differ: the only docs `_revs_diff` needs to look at. */
export const findRevsDiffCandidates = (source: LeafMap, target: LeafMap): string[] => {
    const ids: string[] = [];
    for (const [id, sourceDoc] of source) {
        const targetDoc = target.get(id);
        if (targetDoc && !sameLeafSet(sourceDoc.leaves, targetDoc.leaves)) {
            ids.push(id);
        }
    }
    return ids;
};

/** Splits a list into chunks of `size`. */
export const chunkIds = <T>(items: T[], size: number): T[][] => {
    const chunks: T[][] = [];
    const step = Math.max(1, Math.floor(size));
    for (let index = 0; index < items.length; index += step) {
        chunks.push(items.slice(index, index + step));
    }
    return chunks;
};

/** `_revs_diff` request body for `ids`, taking each doc's leaves from `map`. */
export const buildRevsDiffBody = (ids: string[], map: LeafMap): Record<string, string[]> => {
    const body: Record<string, string[]> = {};
    for (const id of ids) {
        const doc = map.get(id);
        if (doc) body[id] = doc.leaves;
    }
    return body;
};

/** `_revs_diff` response -> id -> revisions the asked database does not know. */
export const parseRevsDiff = (payload: unknown): Map<string, string[]> => {
    const map = new Map<string, string[]>();
    if (!payload || typeof payload !== "object") return map;
    for (const [id, value] of Object.entries(payload as Record<string, unknown>)) {
        const missing = (value as { missing?: unknown })?.missing;
        if (Array.isArray(missing) && missing.length) {
            map.set(id, missing.filter((rev): rev is string => typeof rev === "string"));
        }
    }
    return map;
};

/**
 * Sorts every source doc into what replication will do with it on the target.
 * `targetMissing`: source revisions the target lacks; `sourceMissing`: target revisions the
 * source lacks (both from `_revs_diff`, only for `findRevsDiffCandidates` ids).
 */
export const classifyDocs = (input: {
    source: LeafMap;
    target: LeafMap;
    targetMissing: Map<string, string[]>;
    sourceMissing: Map<string, string[]>;
}): DocClassification => {
    const result: DocClassification = {
        newDocs: [],
        updated: [],
        deleted: [],
        conflicts: [],
        identical: 0,
        targetAhead: [],
        targetOnly: 0,
        tombstones: 0,
    };

    for (const [id, sourceDoc] of input.source) {
        const targetDoc = input.target.get(id);

        if (!targetDoc) {
            if (sourceDoc.deleted) result.tombstones += 1;
            else result.newDocs.push(id);
            continue;
        }

        if (sameLeafSet(sourceDoc.leaves, targetDoc.leaves)) {
            result.identical += 1;
            continue;
        }

        const targetLacks = input.targetMissing.get(id) ?? [];
        if (!targetLacks.length) {
            // The target already has every source revision somewhere in its tree.
            result.targetAhead.push(id);
            continue;
        }

        const sourceLacks = input.sourceMissing.get(id) ?? [];
        if (!sourceLacks.length) {
            // Fast-forward: the target's revisions are all ancestors of the source's.
            if (sourceDoc.deleted && targetDoc.deleted) result.tombstones += 1;
            else if (sourceDoc.deleted) result.deleted.push(id);
            else result.updated.push(id);
            continue;
        }

        // Both sides have revisions the other lacks: the target gets a second branch.
        if (sourceDoc.deleted && targetDoc.deleted) {
            result.tombstones += 1;
        } else if (sourceDoc.deleted) {
            // The target's live branch keeps winning; the source tombstone lands as a hidden leaf.
            result.targetAhead.push(id);
        } else if (targetDoc.deleted) {
            // The source's live branch wins over the target's tombstone: the doc comes back.
            result.updated.push(id);
        } else {
            const sourceWins =
                compareRevWinner(
                    { rev: sourceDoc.winner, deleted: false },
                    { rev: targetDoc.winner, deleted: false },
                ) > 0;
            result.conflicts.push({
                id,
                sourceRev: sourceDoc.winner,
                targetRev: targetDoc.winner,
                winner: sourceWins ? "source" : "target",
            });
        }
    }

    for (const [id, targetDoc] of input.target) {
        if (!input.source.has(id) && !targetDoc.deleted) {
            result.targetOnly += 1;
        }
    }

    return result;
};

/** Live docs with more than one leaf: they may hold conflicts (a deleted leaf also counts as a leaf). */
export const pickConflictCandidates = (map: LeafMap): string[] => {
    const ids: string[] = [];
    for (const [id, doc] of map) {
        if (!doc.deleted && doc.leaves.length > 1) ids.push(id);
    }
    return ids;
};

/** `_all_docs?include_docs=true&conflicts=true` rows -> ids that really have `_conflicts`. */
export const parseConflictedDocs = (payload: unknown): string[] => {
    const rows = (payload as { rows?: unknown })?.rows;
    if (!Array.isArray(rows)) return [];
    const ids: string[] = [];
    for (const row of rows) {
        const doc = (row as { doc?: { _id?: unknown; _conflicts?: unknown } })?.doc;
        if (doc && typeof doc._id === "string" && Array.isArray(doc._conflicts) && doc._conflicts.length) {
            ids.push(doc._id);
        }
    }
    return ids;
};

/** Design doc rows (`include_docs=true`) -> ids that define `validate_doc_update`. */
export const parseValidators = (payload: unknown): string[] => {
    const rows = (payload as { rows?: unknown })?.rows;
    if (!Array.isArray(rows)) return [];
    return rows
        .map((row) => (row as { doc?: { _id?: unknown; validate_doc_update?: unknown } })?.doc)
        .filter(
            (doc): doc is { _id: string; validate_doc_update: string } =>
                Boolean(doc) &&
                typeof doc!._id === "string" &&
                doc!._id.startsWith("_design/") &&
                typeof doc!.validate_doc_update === "string" &&
                doc!.validate_doc_update.trim().length > 0,
        )
        .map((doc) => doc._id);
};

/** `_design/*` ids among the docs this run changes on the target. */
export const collectAffectedDesignDocs = (classification: DocClassification): string[] => {
    const ids = [
        ...classification.newDocs,
        ...classification.updated,
        ...classification.deleted,
        ...classification.conflicts.map((entry) => entry.id),
    ];
    return ids.filter((id) => id.startsWith("_design/")).sort();
};

/** First `cap` ids (sorted) plus the total, for the "and N more" lists. */
export const capList = (ids: string[], cap = PREVIEW_LIST_CAP): PreviewDocList => ({
    total: ids.length,
    ids: [...ids].sort((a, b) => a.localeCompare(b)).slice(0, cap),
});

const plural = (count: number, one: string, many = `${one}s`): string =>
    `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

const isActiveJobState = (state: string | null | undefined): boolean =>
    Boolean(state) && (ACTIVE_JOB_STATES as readonly string[]).includes(state as string);

export const buildCounts = (
    classification: DocClassification | null,
    extras: { existingTargetConflicts: number; sourceConflicts: number; designDocs: number },
): PreviewCounts => {
    const c = classification;
    const newDocs = c?.newDocs.length ?? 0;
    const updated = c?.updated.length ?? 0;
    const deleted = c?.deleted.length ?? 0;
    const conflicts = c?.conflicts.length ?? 0;
    const tombstones = c?.tombstones ?? 0;
    const totalToWrite = newDocs + updated + deleted + conflicts;
    return {
        newDocs,
        updated,
        deleted,
        conflicts,
        identical: c?.identical ?? 0,
        targetAhead: c?.targetAhead.length ?? 0,
        targetOnly: c?.targetOnly ?? 0,
        tombstones,
        existingTargetConflicts: extras.existingTargetConflicts,
        sourceConflicts: extras.sourceConflicts,
        designDocs: extras.designDocs,
        totalToWrite,
        expectedWrites: totalToWrite + tombstones,
    };
};

/**
 * Turns the gathered facts into issues (info / warning / blocker) and one verdict.
 * Blockers disable the confirm button; warnings are shown prominently but need no extra step.
 */
export const buildPreviewReport = (input: PreviewReportInput): PreviewReport => {
    const issues: PreviewIssue[] = [];
    const add = (issue: PreviewIssue) => issues.push(issue);
    const sourceSide = input.direction === "down" ? "remote" : "local";
    const targetSide = input.direction === "down" ? "local" : "remote";
    const sideName = (side: "remote" | "local") =>
        side === "remote" ? `the remote (${input.remoteLabel})` : "this server";

    const counts = buildCounts(input.classification, {
        existingTargetConflicts: input.existingTargetConflicts,
        sourceConflicts: input.sourceConflicts,
        designDocs: input.designDocsAffected.length,
    });

    // -- blockers --
    if (input.connectionFailure) {
        const failure = input.connectionFailure;
        const where = failure.side === "remote" ? `the remote (${input.remoteLabel})` : "the local CouchDB";
        const titles: Record<ConnectionFailureKind, string> = {
            unreachable: `Cannot reach ${where}`,
            timeout: `${failure.side === "remote" ? "The remote" : "The local CouchDB"} did not answer in time`,
            auth: `${failure.side === "remote" ? "The remote" : "The local CouchDB"} refused the login`,
            http: `${failure.side === "remote" ? "The remote" : "The local CouchDB"} returned an error`,
            blocked: `${failure.side === "remote" ? "The remote" : "The local CouchDB"} address is not allowed`,
            config: "Local CouchDB configuration is missing",
        };
        add({
            code: `${failure.side}-${failure.kind}`,
            level: "blocker",
            title: titles[failure.kind],
            detail: failure.message,
        });
    }

    if (SYSTEM_DB_BLOCKLIST.has(input.dbName) || (input.dbName.startsWith("_") && input.dbName !== "_users")) {
        add({
            code: "system-database",
            level: "blocker",
            title: `${input.dbName} is a CouchDB system database`,
            detail: "Replicating it would copy server internals (jobs, global state) between servers.",
        });
    } else if (input.dbName === "_users") {
        add({
            code: "users-database",
            level: "warning",
            title: "_users holds logins",
            detail: `Accounts and password hashes are copied to ${sideName(targetSide)}; matching usernames there may be changed.`,
        });
    }

    if (!input.connectionFailure && !input.sourceExists) {
        add({
            code: "source-missing",
            level: "blocker",
            title: `${input.dbName} does not exist on ${sideName(sourceSide)}`,
            detail: "There is nothing to copy from.",
        });
    }

    if (isActiveJobState(input.jobs.sameDirectionState)) {
        add({
            code: "already-running",
            level: "blocker",
            title: "This replication is already running",
            detail: `Its job is ${input.jobs.sameDirectionState}. Wait for it to finish, or open its live view from the table.`,
        });
    }

    // -- warnings --
    if (counts.conflicts > 0) {
        const sourceWins = input.classification?.conflicts.filter((entry) => entry.winner === "source").length ?? 0;
        add({
            code: "conflicts",
            level: "warning",
            title: `${plural(counts.conflicts, "document")} will end up in conflict`,
            detail: `Both servers changed ${counts.conflicts === 1 ? "it" : "them"} separately. Nothing is lost: ${sideName(targetSide)} keeps both versions and CouchDB picks a winner (${sourceWins} from ${sideName(sourceSide)}, ${counts.conflicts - sourceWins} kept from ${sideName(targetSide)}).`,
        });
    }

    if (counts.deleted > 0) {
        add({
            code: "deletions",
            level: "warning",
            title: `${plural(counts.deleted, "deletion")} will be copied`,
            detail: `These documents were deleted on ${sideName(sourceSide)} and will be deleted on ${sideName(targetSide)} too.`,
        });
    }

    if (input.direction === "up" && counts.totalToWrite > 0) {
        add({
            code: "push-to-remote",
            level: "warning",
            title: `Pushing ${plural(counts.totalToWrite, "document")} to the remote`,
            detail: `${input.remoteLabel} is changed directly. If it is the live site, visitors see these changes right away.`,
        });
    }

    if (input.designDocsAffected.length > 0) {
        add({
            code: "design-docs",
            level: "warning",
            title: `${plural(input.designDocsAffected.length, "design document")} will change`,
            detail: `${input.designDocsAffected.slice(0, 3).join(", ")}${input.designDocsAffected.length > 3 ? ", …" : ""}. Views are rebuilt and validation rules may change on ${sideName(targetSide)}.`,
        });
    }

    if (input.targetValidators.length > 0 && counts.totalToWrite > 0) {
        add({
            code: "validators",
            level: "warning",
            title: `${sideName(targetSide).replace(/^t/, "T")} validates writes`,
            detail: `${input.targetValidators.join(", ")} define${input.targetValidators.length === 1 ? "s" : ""} validate_doc_update; documents it rejects are counted as write failures.`,
        });
    }

    if (counts.totalToWrite >= LARGE_REPLICATION_THRESHOLD) {
        add({
            code: "large-volume",
            level: "warning",
            title: `Large run: ${plural(counts.totalToWrite, "document")}`,
            detail: "This can take a while and load both servers. You can close this window; it keeps running.",
        });
    }

    if (isActiveJobState(input.jobs.oppositeDirectionState)) {
        add({
            code: "opposite-running",
            level: "warning",
            title: "A replication in the other direction is running",
            detail: "Running both directions at once makes the two servers trade changes back and forth.",
        });
    }

    if (!input.connectionFailure && input.sourceExists && !input.targetExists) {
        add({
            code: "target-created",
            level: input.direction === "up" ? "warning" : "info",
            title: `${input.dbName} will be created on ${sideName(targetSide)}`,
            detail: "A new CouchDB 3 database is admins-only until its _security is set.",
        });
    }

    // -- info --
    if (counts.existingTargetConflicts > 0) {
        add({
            code: "existing-conflicts",
            level: "info",
            title: `${plural(counts.existingTargetConflicts, "document")} on ${sideName(targetSide)} already ${counts.existingTargetConflicts === 1 ? "has" : "have"} conflicts`,
        });
    }

    if (counts.sourceConflicts > 0) {
        add({
            code: "source-conflicts",
            level: "info",
            title: `${plural(counts.sourceConflicts, "document")} on ${sideName(sourceSide)} ${counts.sourceConflicts === 1 ? "carries" : "carry"} conflicts`,
            detail: "Their conflicting versions are copied as they are.",
        });
    }

    if (counts.targetOnly > 0) {
        add({
            code: "target-only",
            level: "info",
            title: `${plural(counts.targetOnly, "document")} only on ${sideName(targetSide)} ${counts.targetOnly === 1 ? "stays" : "stay"} untouched`,
            detail: "Replication is one-way and never removes documents the source does not know.",
        });
    }

    if (counts.targetAhead > 0) {
        add({
            code: "target-ahead",
            level: "info",
            title: `${plural(counts.targetAhead, "document")} on ${sideName(targetSide)} ${counts.targetAhead === 1 ? "is newer and stays" : "are newer and stay"} as ${counts.targetAhead === 1 ? "it is" : "they are"}`,
        });
    }

    if (input.jobs.sameDirectionState === "failed" || input.jobs.sameDirectionState === "error") {
        add({
            code: "previous-failed",
            level: "info",
            title: "The previous run failed",
            detail: input.jobs.sameDirectionError
                ? `${input.jobs.sameDirectionError}. Starting again replaces that job.`
                : "Starting again replaces that job.",
        });
    }

    if (input.jobs.legacyDocExists) {
        add({
            code: "legacy-job",
            level: "info",
            title: `An older job doc (datasync-${input.dbName}) is still in _replicator`,
            detail: "It is not touched; remove it from _replicator if it is no longer needed.",
        });
    }

    if (input.partial) {
        add({ code: "partial", level: "info", title: "Part of the analysis was skipped", detail: input.partial });
    }

    const blockers = issues.filter((issue) => issue.level === "blocker");
    const warnings = issues.filter((issue) => issue.level === "warning");

    let verdict: PreviewVerdict;
    if (blockers.length) {
        verdict = {
            level: "blocked",
            title: "Blocked",
            detail: blockers.length === 1 ? blockers[0]!.title : `${blockers.length} problems must be fixed first.`,
        };
    } else if (counts.conflicts > 0) {
        verdict = {
            level: "review",
            title: `Review ${plural(counts.conflicts, "conflict")}`,
            detail: `${plural(counts.totalToWrite, "document")} change; ${counts.conflicts === 1 ? "one diverged" : `${counts.conflicts} diverged`} on both servers.`,
        };
    } else if (counts.totalToWrite === 0) {
        verdict = {
            level: "in-sync",
            title: "Already in sync",
            detail: `${sideName(targetSide).replace(/^t/, "T")} already has everything from ${sideName(sourceSide)}.`,
        };
    } else if (warnings.length) {
        verdict = {
            level: "review",
            title: `Review ${plural(warnings.length, "warning")}`,
            detail: `${plural(counts.totalToWrite, "document")} will change on ${sideName(targetSide)}.`,
        };
    } else {
        verdict = {
            level: "safe",
            title: "Safe to replicate",
            detail: `${plural(counts.totalToWrite, "document")} will change on ${sideName(targetSide)}; no conflicts.`,
        };
    }

    const order: Record<PreviewIssueLevel, number> = { blocker: 0, warning: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level]);

    return { verdict, issues, counts };
};

/** Turns a fetch failure into a readable message (never a bare 500). */
export const describeFetchFailure = (
    error: unknown,
    side: "remote" | "local",
): ConnectionFailure => {
    const name = (error as { name?: string })?.name;
    const code = (error as { code?: string })?.code;
    if (name === "TimeoutError" || name === "AbortError" || code === "timeout" || code === "aborted") {
        return { side, kind: "timeout", message: "No answer before the time limit." };
    }

    const reasons: Record<string, string> = {
        ENOTFOUND: "The host name does not resolve.",
        ECONNREFUSED: "The connection was refused (is CouchDB running on that port?).",
        ECONNRESET: "The connection was reset.",
        EHOSTUNREACH: "The host is unreachable.",
        ETIMEDOUT: "The connection timed out.",
        CERT_HAS_EXPIRED: "The server's TLS certificate has expired.",
        DEPTH_ZERO_SELF_SIGNED_CERT: "The server uses a self-signed TLS certificate.",
        UNABLE_TO_VERIFY_LEAF_SIGNATURE: "The server's TLS certificate cannot be verified.",
    };
    const cause = (error as { cause?: { code?: string; message?: string } })?.cause;
    const causeCode = cause?.code;

    if (side === "remote") {
        if (code === "blocked-address" || code === "host-not-allowed" || code === "invalid-url") {
            return { side, kind: "blocked", message: "The remote address is not permitted." };
        }
        if (code === "redirect") {
            return { side, kind: "http", message: "The remote server returned an unexpected redirect." };
        }
        if (code === "too-large") {
            return { side, kind: "http", message: "The remote response was too large." };
        }
        const message =
            (causeCode && reasons[causeCode]) ||
            (code === "dns" ? "The host name does not resolve." : "The remote server could not be reached.");
        return { side, kind: causeCode === "ETIMEDOUT" ? "timeout" : "unreachable", message };
    }

    const message =
        (causeCode && reasons[causeCode]) ||
        cause?.message ||
        (error instanceof Error ? error.message : "The request failed.");
    return { side, kind: causeCode === "ETIMEDOUT" ? "timeout" : "unreachable", message };
};

/** Maps a non-OK CouchDB status to a connection failure (401/403 are login problems). */
export const describeHttpFailure = (
    status: number,
    body: string,
    side: "remote" | "local",
): ConnectionFailure => {
    if (side === "remote") {
        if (status === 401 || status === 403) {
            return {
                side,
                kind: "auth",
                message: "The remote server refused the username or password.",
            };
        }
        return { side, kind: "http", message: `The remote server returned HTTP ${status}.` };
    }
    let reason = "";
    try {
        const parsed = JSON.parse(body) as { reason?: string; error?: string };
        reason = parsed.reason || parsed.error || "";
    } catch {
        reason = body.slice(0, 200);
    }
    if (status === 401 || status === 403) {
        return {
            side,
            kind: "auth",
            message: reason ? `CouchDB says: ${reason}` : "Check the username and password.",
        };
    }
    return { side, kind: "http", message: `HTTP ${status}${reason ? `: ${reason}` : ""}` };
};

/** One side of the replication as the preview reports it. */
export interface PreviewSideSummary {
    role: "source" | "target";
    side: "remote" | "local";
    /** Host for the remote, "this server" for the local CouchDB. */
    label: string;
    exists: boolean;
    docCount: number | null;
    deletedCount: number | null;
    sizeBytes: number | null;
    updateSeq: string | null;
}

/** Response of `POST /api/datasync/replicate-preview`. */
export interface ReplicationPreviewResponse {
    dbName: string;
    direction: ReplicationDirection;
    analyzedAt: string;
    durationMs: number;
    /** False when the analysis stopped early (see the blocker issue). */
    complete: boolean;
    source: PreviewSideSummary;
    target: PreviewSideSummary;
    verdict: PreviewVerdict;
    issues: PreviewIssue[];
    counts: PreviewCounts;
    docs: {
        newDocs: PreviewDocList;
        updated: PreviewDocList;
        deleted: PreviewDocList;
        conflicts: { total: number; items: ConflictForecast[] };
        existingConflicts: PreviewDocList;
        designDocs: PreviewDocList;
    };
}
