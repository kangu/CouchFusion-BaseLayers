import { createError, defineEventHandler, getQuery, getRouterParam, useRuntimeConfig } from "#database/http";
import { assertAdminSession } from "#auth/server/utils/assert-admin-session";

interface ReplicationStatusResponse {
  state?: string;
  error?: string;
  info?: string;
}

type ReplicationDirection = "down" | "up";

interface SchedulerDoc {
  state?: string;
  error_count?: number;
  start_time?: string;
  last_updated?: string;
  info?: Record<string, unknown> | null;
}

const toNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** `_scheduler/docs` info / `_active_tasks` / `_replication_stats` -> one camelCase shape. */
const normalizeSchedulerStats = (raw: Record<string, unknown> | null) => {
  if (!raw) {
    return null;
  }
  return {
    docsRead: toNumber(raw.docs_read) ?? 0,
    docsWritten: toNumber(raw.docs_written) ?? 0,
    docWriteFailures: toNumber(raw.doc_write_failures) ?? 0,
    changesPending: toNumber(raw.changes_pending),
    revisionsChecked: toNumber(raw.revisions_checked) ?? 0,
    missingRevisionsFound: toNumber(raw.missing_revisions_found) ?? 0,
    checkpointedSourceSeq:
      typeof raw.checkpointed_source_seq === "string"
        ? raw.checkpointed_source_seq
        : typeof raw.checkpointed_source_seq === "number"
          ? String(raw.checkpointed_source_seq)
          : null,
  };
};

const buildReplicatorId = (
  dbName: string,
  direction: ReplicationDirection,
): string => {
  return `datasync-${direction}-${dbName}`;
};

export default defineEventHandler(async (event) => {
  await assertAdminSession(event);

  const runtimeConfig = useRuntimeConfig();
  const localCouchUrl =
    typeof runtimeConfig.couchUrl === "string"
      ? runtimeConfig.couchUrl.replace(/\/+$/, "")
      : "";
  const localAdminAuth = process.env.COUCHDB_ADMIN_AUTH;

  const dbName = getRouterParam(event, "db_name");
  const query = getQuery(event);
  const direction: ReplicationDirection = query.direction === "up" ? "up" : "down";
  if (!dbName) {
    throw createError({ statusCode: 400, statusMessage: "Database name missing." });
  }

  if (!localCouchUrl || !localAdminAuth) {
    throw createError({
      statusCode: 500,
      statusMessage: "Local CouchDB configuration missing.",
    });
  }

  const authHeader = `Basic ${localAdminAuth}`;
  const replicatorId = buildReplicatorId(dbName, direction);

  const replicatorResponse = await fetch(
    `${localCouchUrl}/_replicator/${encodeURIComponent(replicatorId)}`,
    {
      headers: {
        Authorization: authHeader,
      },
    },
  );

  if (replicatorResponse.status === 404) {
    return {
      direction,
      state: "not_found",
      error: null,
      warning: null,
      task: null,
    };
  }

  if (!replicatorResponse.ok) {
    const detail = await replicatorResponse.text();
    throw createError({
      statusCode: replicatorResponse.status,
      statusMessage: detail || "Failed to read replication job.",
    });
  }

  const replicatorDoc = await replicatorResponse.json();

  // The scheduler knows the live state and counters of the job (CouchDB 3.x); the doc itself
  // only gets `_replication_state` once the job finishes. Missing scheduler info is not an error.
  let scheduler: SchedulerDoc | null = null;
  try {
    const schedulerResponse = await fetch(
      `${localCouchUrl}/_scheduler/docs/_replicator/${encodeURIComponent(replicatorId)}`,
      { headers: { Authorization: authHeader } },
    );
    if (schedulerResponse.ok) {
      scheduler = (await schedulerResponse.json()) as SchedulerDoc;
    }
  } catch {
    scheduler = null;
  }

  const docState: string | undefined = replicatorDoc._replication_state;
  const state = scheduler?.state || docState || "unknown";
  const schedulerError =
    typeof scheduler?.info?.error === "string" ? scheduler.info.error : null;
  const error =
    state === "failed" || state === "error" || docState === "error" || docState === "failed"
      ? replicatorDoc._replication_state_reason || schedulerError || "The replication failed."
      : null;
  const warning =
    state === "crashing" && schedulerError
      ? schedulerError
      : Array.isArray(replicatorDoc._replication_state_info) &&
          replicatorDoc._replication_state_info.length
        ? JSON.stringify(replicatorDoc._replication_state_info)
        : null;

  const activeTasksResponse = await fetch(`${localCouchUrl}/_active_tasks`, {
    headers: {
      Authorization: authHeader,
    },
  });

  if (!activeTasksResponse.ok) {
    const detail = await activeTasksResponse.text();
    throw createError({
      statusCode: activeTasksResponse.status,
      statusMessage: detail || "Failed to read active tasks.",
    });
  }

  const activeTasks = await activeTasksResponse.json();
  const task = Array.isArray(activeTasks)
    ? activeTasks.find((entry) =>
        entry &&
        (entry.replication_id === replicatorId ||
          entry.doc_id === replicatorId ||
          entry.database === replicatorId),
      )
    : null;

  // Live counters: the running task first, then the scheduler (also keeps finished stats),
  // then the stats CouchDB wrote into the doc when the job ended.
  const schedulerInfo =
    scheduler?.info && typeof scheduler.info === "object" && "docs_written" in scheduler.info
      ? scheduler.info
      : null;
  const rawStats =
    (task && typeof task === "object" ? (task as Record<string, unknown>) : null) ??
    schedulerInfo ??
    replicatorDoc._replication_stats ??
    null;

  return {
    direction,
    state,
    error,
    warning,
    task,
    // Added for the live view; older clients ignore these.
    stats: normalizeSchedulerStats(rawStats),
    startTime: scheduler?.start_time ?? replicatorDoc._replication_stats?.start_time ?? null,
    lastUpdated: scheduler?.last_updated ?? replicatorDoc._replication_state_time ?? null,
    errorCount: typeof scheduler?.error_count === "number" ? scheduler.error_count : 0,
  };
});
