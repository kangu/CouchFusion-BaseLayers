import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import {
    assertDatasyncAdmin,
    getDatasyncAllowedHosts,
    logDatasyncRemoteFailure,
    resolveDatasyncRemoteHost,
} from "#database/server/utils/datasync-remote";
import { remoteFetch } from "#database/utils/remote-fetch";
import {
    buildPreviewReport,
    buildRevsDiffBody,
    capList,
    chunkIds,
    classifyDocs,
    collectAffectedDesignDocs,
    describeFetchFailure,
    describeHttpFailure,
    findRevsDiffCandidates,
    parseChangesFeed,
    parseConflictedDocs,
    parseRevsDiff,
    parseValidators,
    pickConflictCandidates,
    PREVIEW_LIST_CAP,
    type ConnectionFailure,
    type DocClassification,
    type LeafMap,
    type ReplicationDirection,
    type ReplicationJobsSnapshot,
    type ReplicationPreviewResponse,
} from "#database/utils/replication-preview";

/**
 * POST /api/datasync/replicate-preview
 *
 * Read-only preflight for "Replicate down/up": works out what a one-way replication of
 * `dbName` would do on the target (new, updated, deleted and conflicting docs), and what could
 * go wrong (unreachable remote, missing database, running job, validators, design docs…).
 * It never writes anything. Document bodies are not read except for design docs on the target
 * and a capped set of docs with several leaves (to confirm real conflicts).
 *
 * Unreachable / refused servers are reported as blockers in a 200 answer, so the dialog can
 * show them; only bad input answers 400.
 */

interface PreviewPayload {
    host?: unknown;
    username?: unknown;
    password?: unknown;
    dbName?: unknown;
    direction?: unknown;
}

interface DbInfo {
    doc_count?: number;
    doc_del_count?: number;
    update_seq?: string;
    sizes?: { file?: number; active?: number; external?: number };
}

/** Per request. Large `_changes` feeds are the slow part. */
const REQUEST_TIMEOUT_MS = 30_000;
/** Whole analysis. */
const OVERALL_TIMEOUT_MS = 75_000;
const REVS_DIFF_BATCH = 500;
const REVS_DIFF_CONCURRENCY = 4;
/** Docs with several leaves checked for real `_conflicts` per side. */
const CONFLICT_CHECK_CAP = 300;

class CouchCallError extends Error {
    constructor(readonly failure: ConnectionFailure) {
        super(failure.message);
    }
}

interface Side {
    side: "remote" | "local";
    baseUrl: string;
    auth: string;
}

const createCaller = (overall: AbortSignal, allowedHosts: unknown) => {
    const call = async <T>(
        side: Side,
        path: string,
        init: { method?: string; body?: unknown; allow404?: boolean } = {},
    ): Promise<T | null> => {
        const method = init.method ?? "GET";
        const headers: Record<string, string> = {
            Authorization: side.auth,
            Accept: "application/json",
            ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        };
        const body = init.body !== undefined ? JSON.stringify(init.body) : undefined;
        const signal = AbortSignal.any([overall, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
        let response: Response;
        try {
            if (side.side === "remote") {
                response = await remoteFetch(`${side.baseUrl}${path}`, {
                    method,
                    headers,
                    body,
                    signal,
                    timeoutMs: REQUEST_TIMEOUT_MS,
                    allowedHosts,
                });
            } else {
                response = await fetch(`${side.baseUrl}${path}`, {
                    method,
                    headers,
                    body,
                    signal,
                });
            }
        } catch (error) {
            if (side.side === "remote") logDatasyncRemoteFailure("replicate-preview", error);
            throw new CouchCallError(describeFetchFailure(error, side.side));
        }
        if (response.status === 404 && init.allow404) {
            return null;
        }
        if (!response.ok) {
            const errorBody = side.side === "local" ? await response.text().catch(() => "") : "";
            throw new CouchCallError(describeHttpFailure(response.status, errorBody, side.side));
        }
        try {
            return (await response.json()) as T;
        } catch {
            throw new CouchCallError({ side: side.side, kind: "http", message: "The answer was not valid JSON." });
        }
    };
    return call;
};

/** Runs `task` over `items` with at most `limit` in flight. */
const mapLimit = async <T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> => {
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

const SCHEDULER_ACTIVE = new Set(["initializing", "running", "pending", "crashing"]);

export default defineEventHandler(async (event) => {
    await assertDatasyncAdmin(event, { mutation: true });
    const startedAt = Date.now();

    const runtimeConfig = useRuntimeConfig();
    const localCouchUrl =
        typeof runtimeConfig.couchUrl === "string" ? runtimeConfig.couchUrl.replace(/\/+$/, "") : "";
    const localAdminAuth = process.env.COUCHDB_ADMIN_AUTH;

    const body = (await readBody(event).catch(() => null)) as PreviewPayload | null;
    if (!body) {
        throw createError({ statusCode: 400, statusMessage: "Missing request body." });
    }

    const host = typeof body.host === "string" ? body.host : "";
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";
    const dbName = typeof body.dbName === "string" ? body.dbName : "";
    const direction: ReplicationDirection = body.direction === "up" ? "up" : "down";

    const normalizedHost = resolveDatasyncRemoteHost(host, runtimeConfig);
    if (!username || !password) {
        throw createError({ statusCode: 400, statusMessage: "Username and password are required." });
    }
    if (!dbName) {
        throw createError({ statusCode: 400, statusMessage: "Database name is required." });
    }

    let remoteLabel = normalizedHost;
    try {
        remoteLabel = new URL(normalizedHost).host;
    } catch {
        // keep the full address
    }

    const remote: Side = {
        side: "remote",
        baseUrl: normalizedHost,
        auth: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
    };
    const local: Side = { side: "local", baseUrl: localCouchUrl, auth: `Basic ${localAdminAuth ?? ""}` };
    const source = direction === "down" ? remote : local;
    const target = direction === "down" ? local : remote;
    const dbPath = `/${encodeURIComponent(dbName)}`;

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), OVERALL_TIMEOUT_MS);
    const call = createCaller(controller.signal, getDatasyncAllowedHosts(runtimeConfig));

    let connectionFailure: ConnectionFailure | null = null;
    let sourceInfo: DbInfo | null = null;
    let targetInfo: DbInfo | null = null;
    let classification: DocClassification | null = null;
    let existingTargetConflicts: string[] = [];
    let sourceConflicts: string[] = [];
    let targetValidators: string[] = [];
    const partialNotes: string[] = [];
    const jobs: ReplicationJobsSnapshot = {
        sameDirectionState: null,
        sameDirectionError: null,
        oppositeDirectionState: null,
        legacyDocExists: false,
    };

    try {
        if (!localCouchUrl || !localAdminAuth) {
            throw new CouchCallError({
                side: "local",
                kind: "config",
                message: "couchUrl or COUCHDB_ADMIN_AUTH is not set for this app.",
            });
        }

        // 1. Both databases (also proves both logins work), plus the jobs this feature owns.
        const replicatorId = (dir: ReplicationDirection) => `datasync-${dir}-${dbName}`;
        type SchedulerDoc = { state?: string; info?: { error?: string } | null };
        const readJob = (id: string) =>
            call<SchedulerDoc>(local, `/_scheduler/docs/_replicator/${encodeURIComponent(id)}`, { allow404: true });

        const [sourceDb, targetDb, sameJob, oppositeJob, legacyDoc] = await Promise.all([
            call<DbInfo>(source, dbPath, { allow404: true }),
            call<DbInfo>(target, dbPath, { allow404: true }),
            readJob(replicatorId(direction)),
            readJob(replicatorId(direction === "down" ? "up" : "down")),
            call<{ _id: string }>(local, `/_replicator/${encodeURIComponent(`datasync-${dbName}`)}`, { allow404: true }),
        ]);
        sourceInfo = sourceDb;
        targetInfo = targetDb;
        jobs.sameDirectionState = sameJob?.state ?? null;
        jobs.sameDirectionError =
            typeof sameJob?.info?.error === "string" ? sameJob.info.error : null;
        jobs.oppositeDirectionState = oppositeJob?.state ?? null;
        jobs.legacyDocExists = Boolean(legacyDoc);

        if (sourceInfo) {
            // 2. Every doc id with its leaf revisions on both sides; no bodies.
            const changesPath = `${dbPath}/_changes?style=all_docs&seq_interval=10000`;
            const [sourceChanges, targetChanges] = await Promise.all([
                call<{ results?: unknown[] }>(source, changesPath),
                targetInfo ? call<{ results?: unknown[] }>(target, changesPath) : Promise.resolve(null),
            ]);
            const sourceLeaves: LeafMap = parseChangesFeed(sourceChanges?.results);
            const targetLeaves: LeafMap = parseChangesFeed(targetChanges?.results);

            // 3. For docs on both sides with different leaves: who lacks what (both directions, batched).
            const candidates = findRevsDiffCandidates(sourceLeaves, targetLeaves);
            const batches = chunkIds(candidates, REVS_DIFF_BATCH);
            const targetMissing = new Map<string, string[]>();
            const sourceMissing = new Map<string, string[]>();
            await mapLimit(batches, REVS_DIFF_CONCURRENCY, async (ids) => {
                const [onTarget, onSource] = await Promise.all([
                    call<unknown>(target, `${dbPath}/_revs_diff`, {
                        method: "POST",
                        body: buildRevsDiffBody(ids, sourceLeaves),
                    }),
                    call<unknown>(source, `${dbPath}/_revs_diff`, {
                        method: "POST",
                        body: buildRevsDiffBody(ids, targetLeaves),
                    }),
                ]);
                for (const [id, revs] of parseRevsDiff(onTarget)) targetMissing.set(id, revs);
                for (const [id, revs] of parseRevsDiff(onSource)) sourceMissing.set(id, revs);
            });
            classification = classifyDocs({ source: sourceLeaves, target: targetLeaves, targetMissing, sourceMissing });

            // 4. Docs that already carry conflicts (several live leaves), confirmed for a capped set.
            const confirmConflicts = async (side: Side, leaves: LeafMap, label: string) => {
                const ids = pickConflictCandidates(leaves);
                if (!ids.length) return [];
                if (ids.length > CONFLICT_CHECK_CAP) {
                    partialNotes.push(`Only the first ${CONFLICT_CHECK_CAP} of ${ids.length} multi-branch docs on ${label} were checked for conflicts.`);
                }
                const payload = await call<unknown>(side, `${dbPath}/_all_docs?include_docs=true&conflicts=true`, {
                    method: "POST",
                    body: { keys: ids.slice(0, CONFLICT_CHECK_CAP) },
                });
                return parseConflictedDocs(payload);
            };
            [existingTargetConflicts, sourceConflicts] = await Promise.all([
                targetInfo ? confirmConflicts(target, targetLeaves, "the target") : Promise.resolve([]),
                confirmConflicts(source, sourceLeaves, "the source"),
            ]);

            // 5. Validation functions on the target can reject replicated writes.
            if (targetInfo) {
                const designDocs = await call<unknown>(
                    target,
                    `${dbPath}/_all_docs?include_docs=true&startkey=${encodeURIComponent('"_design/"')}&endkey=${encodeURIComponent('"_design0"')}`,
                );
                targetValidators = parseValidators(designDocs);
            }
        }
    } catch (error) {
        if (error instanceof CouchCallError) {
            connectionFailure = error.failure;
        } else {
            connectionFailure = describeFetchFailure(error, "local");
        }
        // Whatever was learned before the failure is not trustworthy as a whole.
        classification = null;
    } finally {
        clearTimeout(overallTimer);
    }

    const designDocsAffected = classification ? collectAffectedDesignDocs(classification) : [];
    const report = buildPreviewReport({
        dbName,
        direction,
        remoteLabel,
        connectionFailure,
        sourceExists: Boolean(sourceInfo),
        targetExists: Boolean(targetInfo),
        classification,
        existingTargetConflicts: existingTargetConflicts.length,
        sourceConflicts: sourceConflicts.length,
        designDocsAffected,
        targetValidators,
        jobs,
        partial: partialNotes.length ? partialNotes.join(" ") : null,
    });

    const sideSummary = (
        info: DbInfo | null,
        role: "source" | "target",
        side: Side,
    ): ReplicationPreviewResponse["source"] => ({
        role,
        side: side.side,
        label: side.side === "remote" ? remoteLabel : "this server",
        exists: Boolean(info),
        docCount: typeof info?.doc_count === "number" ? info.doc_count : null,
        deletedCount: typeof info?.doc_del_count === "number" ? info.doc_del_count : null,
        sizeBytes: typeof info?.sizes?.file === "number" ? info.sizes.file : null,
        updateSeq: typeof info?.update_seq === "string" ? info.update_seq.split("-", 1)[0] ?? null : null,
    });

    const response: ReplicationPreviewResponse = {
        dbName,
        direction,
        analyzedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        complete: classification !== null,
        source: sideSummary(sourceInfo, "source", source),
        target: sideSummary(targetInfo, "target", target),
        verdict: report.verdict,
        issues: report.issues,
        counts: report.counts,
        docs: {
            newDocs: capList(classification?.newDocs ?? []),
            updated: capList(classification?.updated ?? []),
            deleted: capList(classification?.deleted ?? []),
            conflicts: {
                total: classification?.conflicts.length ?? 0,
                items: [...(classification?.conflicts ?? [])]
                    .sort((a, b) => a.id.localeCompare(b.id))
                    .slice(0, PREVIEW_LIST_CAP),
            },
            existingConflicts: capList(existingTargetConflicts),
            designDocs: capList(designDocsAffected),
        },
    };
    return response;
});
