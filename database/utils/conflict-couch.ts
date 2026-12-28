/**
 * CouchDB calls of the datasync conflict resolver, for one server (local or remote).
 *
 * `fetch` is injected, so every call sequence is unit tested with a mocked fetch; the server
 * routes in `server/api/datasync/conflicts/` pass the real one. Plans come from
 * `conflict-resolution.ts`; nothing here decides what to keep, it only runs and verifies.
 *
 * Resolution order (one document):
 *   1. GET  /db/doc?conflicts=true                 -> the leaves must still be the ones the user saw
 *   2. GET  /db/doc?rev=<base>                     -> base attachments (only when a body is written)
 *   3. PUT  /db/doc  { ...merged, _rev: <base> }   -> new revision on the base leaf (skipped if unchanged)
 *   4. DELETE /db/doc?rev=<leaf>  for every other leaf (non-winning first)
 *   5. GET  /db/doc?conflicts=true                 -> confirm `_conflicts` is empty
 * A 409 on step 3 stops before anything is deleted.
 */
import {
    describeFetchFailure,
    describeHttpFailure,
    parseChangesFeed,
    pickConflictCandidates,
    type ConnectionFailure,
} from "./replication-preview";
import { remoteErrorLogFields, remoteFetch } from "./remote-fetch";
import {
    buildBulkDeleteRounds,
    buildWriteDocument,
    docPathSegment,
    isValidRev,
    parseConflictListRows,
    readBulkEntry,
    sameLeafSet,
    stripCouchMeta,
    summarizeResolution,
    type BulkItemResult,
    type BulkKeepWinnerItem,
    type ConflictListItem,
    type DiscardResult,
    type ResolutionPlan,
    type ResolutionResult,
    type RestoreBranch,
} from "./conflict-resolution";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface CouchTarget {
    side: "local" | "remote";
    /** "https://db.example.com" (no trailing slash). */
    baseUrl: string;
    /** Full Authorization header value. */
    auth: string;
    /** Required on the remote side unless a custom `fetch` is injected. */
    allowedHosts?: unknown;
    fetch?: FetchLike;
    timeoutMs?: number;
}

/** A failed CouchDB call, with a readable message and the HTTP status (0 = no answer). */
export class ConflictCouchError extends Error {
    readonly status: number;
    readonly failure: ConnectionFailure;
    readonly couchError: string | null;
    constructor(status: number, failure: ConnectionFailure, couchError: string | null = null) {
        super(failure.message);
        this.name = "ConflictCouchError";
        this.status = status;
        this.failure = failure;
        this.couchError = couchError;
    }
}

interface CallResult<T> {
    status: number;
    ok: boolean;
    data: T | null;
    /** CouchDB's `error` / `reason` on failures. */
    error: string | null;
    reason: string | null;
}

/** Docs with more than one leaf checked per `_all_docs` request. */
const LIST_BATCH = 200;
const LIST_CONCURRENCY = 3;
/** Most multi-leaf candidates checked per scan. */
const LIST_CANDIDATE_CAP = 20_000;
/** Most items returned (the total stays exact). */
const LIST_ITEM_CAP = 2_000;

/** Runs `task` over `items` with at most `limit` in flight. */
const mapLimit = async <T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> => {
    const results: R[] = new Array(items.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await task(items[index]!);
        }
    });
    await Promise.all(workers);
    return results;
};

const chunk = <T>(items: readonly T[], size: number): T[][] => {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
    return chunks;
};

/** Live leaves of the current document state. */
const readLeaves = (doc: Record<string, unknown> | null) => {
    if (!doc || typeof doc._rev !== "string") return { exists: false, winnerRev: null, conflicts: [] as string[] };
    const conflicts = Array.isArray(doc._conflicts) ? doc._conflicts.filter(isValidRev) : [];
    return { exists: true, winnerRev: doc._rev, conflicts };
};

/**
 * Conflict-resolution client for one CouchDB server.
 */
export const createConflictCouch = (target: CouchTarget) => {
    const timeoutMs = target.timeoutMs ?? 30_000;

    /** One JSON request. Network failures throw; HTTP failures come back with `ok: false`. */
    const call = async <T>(method: string, path: string, body?: unknown): Promise<CallResult<T>> => {
        const headers: Record<string, string> = {
            Authorization: target.auth,
            Accept: "application/json",
            ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        };
        const bodyText = body !== undefined ? JSON.stringify(body) : undefined;
        const signal = AbortSignal.timeout(timeoutMs);
        let response: Response;
        try {
            if (target.fetch) {
                response = await target.fetch(`${target.baseUrl}${path}`, { method, headers, body: bodyText, signal });
            } else if (target.side === "remote") {
                response = await remoteFetch(`${target.baseUrl}${path}`, {
                    method,
                    headers,
                    body: bodyText,
                    signal,
                    timeoutMs,
                    allowedHosts: target.allowedHosts ?? "",
                });
            } else {
                response = await fetch(`${target.baseUrl}${path}`, { method, headers, body: bodyText, signal });
            }
        } catch (error) {
            if (target.side === "remote") {
                console.error("[datasync:conflicts] remote request failed", remoteErrorLogFields(error));
            }
            throw new ConflictCouchError(0, describeFetchFailure(error, target.side));
        }
        const text = await response.text().catch(() => "");
        let data: unknown = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = null;
        }
        if (!response.ok) {
            // Remote error details are logged by the route, never echoed to the client.
            if (target.side === "remote") {
                return { status: response.status, ok: false, data: null, error: null, reason: null };
            }
            const parsed = (data ?? {}) as { error?: string; reason?: string };
            return { status: response.status, ok: false, data: null, error: parsed.error ?? null, reason: parsed.reason ?? (text.slice(0, 200) || null) };
        }
        return { status: response.status, ok: true, data: data as T, error: null, reason: null };
    };

    /** Like `call`, but any HTTP failure (except the allowed statuses) throws. */
    const callOrThrow = async <T>(method: string, path: string, body?: unknown, allow: number[] = []): Promise<CallResult<T>> => {
        const result = await call<T>(method, path, body);
        if (!result.ok && !allow.includes(result.status)) {
            throw new ConflictCouchError(
                result.status,
                describeHttpFailure(result.status, JSON.stringify({ error: result.error, reason: result.reason }), target.side),
                result.error,
            );
        }
        return result;
    };

    const dbPath = (dbName: string) => `/${encodeURIComponent(dbName)}`;
    const docPath = (dbName: string, docId: string) => `${dbPath(dbName)}/${docPathSegment(docId)}`;

    /** Current state of one doc (winner + `_conflicts`), null when missing or deleted. */
    const readCurrent = async (dbName: string, docId: string) => {
        const result = await callOrThrow<Record<string, unknown>>("GET", `${docPath(dbName, docId)}?conflicts=true`, undefined, [404]);
        return readLeaves(result.ok ? result.data : null);
    };

    /**
     * Every conflicted doc of a database: `_changes?style=all_docs` gives each doc's leaves
     * (no bodies); docs with several leaves are confirmed with `_all_docs?conflicts=true` in
     * batches (a doc whose other leaves are all deleted is not conflicted).
     */
    const listConflicts = async (dbName: string) => {
        const startedAt = Date.now();
        const info = await callOrThrow<{ doc_count?: number }>("GET", dbPath(dbName), undefined, [404]);
        if (!info.ok) {
            return { exists: false, total: 0, items: [] as ConflictListItem[], truncated: false, candidates: 0, partial: null as string | null, durationMs: Date.now() - startedAt };
        }
        const changes = await callOrThrow<{ results?: unknown[] }>("GET", `${dbPath(dbName)}/_changes?style=all_docs&seq_interval=10000`);
        const candidates = pickConflictCandidates(parseChangesFeed(changes.data?.results));
        const checked = candidates.slice(0, LIST_CANDIDATE_CAP);
        const batches = chunk(checked, LIST_BATCH);
        const found = await mapLimit(batches, LIST_CONCURRENCY, async (keys) => {
            const response = await callOrThrow<unknown>("POST", `${dbPath(dbName)}/_all_docs?include_docs=true&conflicts=true`, { keys });
            return parseConflictListRows(response.data);
        });
        const items = found.flat().sort((a, b) => a.id.localeCompare(b.id));
        return {
            exists: true,
            total: items.length,
            items: items.slice(0, LIST_ITEM_CAP),
            truncated: items.length > LIST_ITEM_CAP,
            candidates: candidates.length,
            partial:
                candidates.length > checked.length
                    ? `Only the first ${checked.length.toLocaleString("en-US")} of ${candidates.length.toLocaleString("en-US")} documents with several branches were checked.`
                    : null,
            durationMs: Date.now() - startedAt,
        };
    };

    /**
     * One conflicted doc: the current winner with `_conflicts`, `_deleted_conflicts` and
     * `_revisions`, plus every other leaf body in one `open_revs` request. Null when the
     * doc does not exist (or is deleted).
     */
    const readConflictDoc = async (dbName: string, docId: string) => {
        const current = await callOrThrow<Record<string, unknown>>(
            "GET",
            `${docPath(dbName, docId)}?conflicts=true&deleted_conflicts=true&revs=true`,
            undefined,
            [404],
        );
        if (!current.ok || !current.data) return null;
        const doc = current.data;
        const others = [
            ...(Array.isArray(doc._conflicts) ? doc._conflicts : []),
            ...(Array.isArray(doc._deleted_conflicts) ? doc._deleted_conflicts : []),
        ].filter(isValidRev);
        const leaves: Record<string, Record<string, unknown> | null> = {};
        if (others.length) {
            const response = await callOrThrow<unknown[]>(
                "GET",
                `${docPath(dbName, docId)}?open_revs=${encodeURIComponent(JSON.stringify(others))}&revs=true&latest=false`,
            );
            for (const rev of others) leaves[rev] = null;
            for (const entry of Array.isArray(response.data) ? response.data : []) {
                const ok = (entry as { ok?: Record<string, unknown> })?.ok;
                if (ok && typeof ok._rev === "string" && ok._rev in leaves) leaves[ok._rev] = ok;
            }
        }
        return { current: doc, leaves };
    };

    /**
     * Runs a plan (see the module comment for the exact calls). Never throws for CouchDB
     * answers about the document itself; those become the result's status.
     */
    const resolve = async (dbName: string, plan: ResolutionPlan): Promise<ResolutionResult> => {
        const path = docPath(dbName, plan.docId);

        // 1. the leaves must be exactly the ones the user compared
        const before = await readCurrent(dbName, plan.docId);
        const leavesNow = before.exists ? [before.winnerRev!, ...before.conflicts] : [];
        if (!sameLeafSet(leavesNow, plan.expectedLeaves)) {
            return {
                status: "stale",
                docId: plan.docId,
                wroteRev: null,
                discarded: [],
                remaining: before.conflicts,
                winnerRev: before.winnerRev,
                currentLeaves: leavesNow,
                message: before.exists
                    ? "The document changed after it was loaded. Nothing was written."
                    : "The document no longer exists. Nothing was written.",
            };
        }

        // 2-3. the merged body as a new revision on top of the base leaf
        let wroteRev: string | null = null;
        if (plan.mode === "merge" && plan.write) {
            const base = await callOrThrow<Record<string, unknown>>("GET", `${path}?rev=${encodeURIComponent(plan.baseRev)}`, undefined, [404]);
            if (!base.ok || !base.data) {
                return {
                    status: "stale",
                    docId: plan.docId,
                    wroteRev: null,
                    discarded: [],
                    remaining: before.conflicts,
                    winnerRev: before.winnerRev,
                    currentLeaves: leavesNow,
                    message: "The base revision could not be read any more. Nothing was written.",
                };
            }
            const written = await call<{ rev?: string }>("PUT", path, buildWriteDocument(plan.docId, plan.baseRev, plan.write.body, base.data._attachments));
            if (!written.ok) {
                const after = await readCurrent(dbName, plan.docId).catch(() => null);
                const conflict = written.status === 409;
                return {
                    status: conflict ? "write-conflict" : "failed",
                    docId: plan.docId,
                    wroteRev: null,
                    discarded: [],
                    remaining: after?.conflicts ?? before.conflicts,
                    winnerRev: after?.winnerRev ?? before.winnerRev,
                    currentLeaves: after?.exists ? [after.winnerRev!, ...after.conflicts] : leavesNow,
                    message: conflict
                        ? "Someone wrote to this document while you were resolving it. Nothing was deleted."
                        : `CouchDB refused the merged revision (HTTP ${written.status}${written.reason ? `: ${written.reason}` : ""}). Nothing was deleted.`,
                };
            }
            wroteRev = written.data?.rev ?? null;
        }

        // 4. every other leaf gets a deletion revision, one at a time, all attempted
        const discarded: DiscardResult[] = [];
        for (const rev of plan.discard) {
            const result = await call<{ rev?: string }>("DELETE", `${path}?rev=${encodeURIComponent(rev)}`);
            if (result.ok) {
                discarded.push({ rev, ok: true, tombstoneRev: result.data?.rev });
            } else if (result.status === 404) {
                discarded.push({ rev, ok: true, alreadyGone: true, status: 404, reason: result.reason ?? undefined });
            } else {
                discarded.push({ rev, ok: false, status: result.status, reason: result.reason ?? result.error ?? undefined });
            }
        }

        // 5. confirm with a fresh read
        const after = await readCurrent(dbName, plan.docId).catch(() => null);
        return summarizeResolution({ plan, wroteRev, discarded, after });
    };

    /**
     * Bulk "keep the current winner": per doc, the winner must still be `winnerRev`
     * (otherwise "stale", untouched); then the listed revisions get deletion revisions via
     * `_bulk_docs` (one entry per doc per round) and the docs are read again.
     */
    const bulkKeepWinner = async (dbName: string, items: readonly BulkKeepWinnerItem[]): Promise<BulkItemResult[]> => {
        const allDocs = `${dbPath(dbName)}/_all_docs?include_docs=true&conflicts=true`;
        const readStates = async (ids: string[]) => {
            const response = await callOrThrow<{ rows?: Array<{ key?: string; doc?: Record<string, unknown> | null }> }>("POST", allDocs, { keys: ids });
            const states = new Map<string, ReturnType<typeof readLeaves>>();
            for (const row of response.data?.rows ?? []) {
                if (typeof row?.key === "string") states.set(row.key, readLeaves(row.doc ?? null));
            }
            return states;
        };

        const before = await readStates(items.map((item) => item.id));
        const results = new Map<string, BulkItemResult>();
        const runnable: Array<{ id: string; discardRevs: string[] }> = [];
        for (const item of items) {
            const state = before.get(item.id);
            if (!state?.exists || state.winnerRev !== item.winnerRev) {
                results.set(item.id, {
                    id: item.id,
                    status: "stale",
                    discarded: [],
                    remaining: state?.conflicts ?? [],
                    message: state?.exists ? "The winning revision changed meanwhile; nothing was discarded." : "The document no longer exists.",
                });
                continue;
            }
            const stillThere = item.discardRevs.filter((rev) => state.conflicts.includes(rev));
            const gone = item.discardRevs.filter((rev) => !state.conflicts.includes(rev));
            results.set(item.id, {
                id: item.id,
                status: "resolved",
                discarded: gone.map((rev) => ({ rev, ok: true, alreadyGone: true })),
                remaining: [],
                message: "",
            });
            if (stillThere.length) runnable.push({ id: item.id, discardRevs: stillThere });
        }

        for (const round of buildBulkDeleteRounds(runnable)) {
            const response = await call<unknown[]>("POST", `${dbPath(dbName)}/_bulk_docs`, { docs: round });
            round.forEach((entry, index) => {
                const outcome: DiscardResult = response.ok
                    ? readBulkEntry(entry._rev, Array.isArray(response.data) ? response.data[index] : null)
                    : { rev: entry._rev, ok: false, status: response.status, reason: response.reason ?? response.error ?? "The request failed." };
                results.get(entry._id)!.discarded.push(outcome);
            });
        }

        const touched = items.filter((item) => results.get(item.id)!.status !== "stale").map((item) => item.id);
        const after = touched.length ? await readStates(touched).catch(() => null) : null;
        for (const id of touched) {
            const result = results.get(id)!;
            const failed = result.discarded.filter((entry) => !entry.ok);
            const state = after?.get(id);
            result.remaining = state ? state.conflicts : failed.map((entry) => entry.rev);
            if (!failed.length && result.remaining.length === 0) {
                result.status = "resolved";
                const count = result.discarded.filter((entry) => !entry.alreadyGone).length;
                result.message = `${count} revision${count === 1 ? "" : "s"} discarded.`;
            } else if (failed.length && failed.length === result.discarded.length) {
                result.status = "failed";
                result.message = failed[0]?.reason ? `Not discarded: ${failed[0].reason}` : "Nothing could be discarded.";
            } else {
                result.status = "partial";
                result.message = failed.length
                    ? `${failed.length} revision${failed.length === 1 ? "" : "s"} could not be discarded.`
                    : `${result.remaining.length} conflicting revision${result.remaining.length === 1 ? "" : "s"} appeared meanwhile.`;
            }
        }
        return items.map((item) => results.get(item.id)!);
    };

    /**
     * Full JSON of the given revisions (`_bulk_get`), for the backup made before a bulk
     * discard. Unreadable revisions come back with `doc: null`.
     */
    const fetchRevisions = async (dbName: string, wanted: ReadonlyArray<{ id: string; revs: readonly string[] }>) => {
        const docs = wanted.flatMap((item) => item.revs.map((rev) => ({ id: item.id, rev })));
        const response = await callOrThrow<{ results?: Array<{ id?: string; docs?: Array<{ ok?: Record<string, unknown>; error?: { rev?: string } }> }> }>(
            "POST",
            `${dbPath(dbName)}/_bulk_get?revs=true`,
            { docs },
        );
        const found = new Map<string, Record<string, unknown>>();
        for (const result of response.data?.results ?? []) {
            for (const entry of result.docs ?? []) {
                if (entry.ok && typeof entry.ok._id === "string" && typeof entry.ok._rev === "string") {
                    found.set(`${entry.ok._id}\u0000${entry.ok._rev}`, entry.ok);
                }
            }
        }
        return docs.map(({ id, rev }) => ({ id, rev, doc: found.get(`${id}\u0000${rev}`) ?? null }));
    };

    /**
     * Undo: brings discarded branches back by writing their old body on top of their
     * tombstone (`PUT { ...body, _rev: <tombstone> }`), so they are live conflicts again.
     * The old revision is read with its attachments while CouchDB still has it (before
     * compaction); otherwise the backup body is used without attachments.
     */
    const restoreBranches = async (dbName: string, docId: string, branches: readonly RestoreBranch[]) => {
        const path = docPath(dbName, docId);
        const results: Array<{ originalRev: string; ok: boolean; rev?: string; usedBackup?: boolean; status?: number; reason?: string }> = [];
        for (const branch of branches) {
            const old = await call<Record<string, unknown>>("GET", `${path}?rev=${encodeURIComponent(branch.originalRev)}&attachments=true`);
            const body = old.ok && old.data ? old.data : null;
            if (!body && !branch.fallbackBody) {
                results.push({ originalRev: branch.originalRev, ok: false, status: old.status, reason: "The old revision is no longer on the server and no backup body was given." });
                continue;
            }
            const restored: Record<string, unknown> = { ...stripCouchMeta(body ?? branch.fallbackBody), _id: docId, _rev: branch.tombstoneRev };
            // inline attachments (attachments=true) are re-sent as new data; stubs cannot point at a tombstone
            const inline = body && body._attachments && typeof body._attachments === "object" ? (body._attachments as Record<string, { content_type?: string; data?: string }>) : null;
            if (inline) {
                const attachments = Object.fromEntries(
                    Object.entries(inline)
                        .filter(([, value]) => typeof value?.data === "string")
                        .map(([name, value]) => [name, { content_type: value.content_type ?? "application/octet-stream", data: value.data }]),
                );
                if (Object.keys(attachments).length) restored._attachments = attachments;
            }
            const written = await call<{ rev?: string }>("PUT", path, restored);
            results.push(
                written.ok
                    ? { originalRev: branch.originalRev, ok: true, rev: written.data?.rev, usedBackup: !body }
                    : { originalRev: branch.originalRev, ok: false, status: written.status, reason: written.reason ?? written.error ?? undefined },
            );
        }
        const after = await readCurrent(dbName, docId).catch(() => null);
        return { results, winnerRev: after?.winnerRev ?? null, conflicts: after?.conflicts ?? [] };
    };

    return { listConflicts, readConflictDoc, resolve, bulkKeepWinner, fetchRevisions, restoreBranches, readCurrent };
};

export type ConflictCouch = ReturnType<typeof createConflictCouch>;
