import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import {
  assertDatasyncAdmin,
  datasyncRemoteFetch,
  readLocalJson,
  readRemoteJson,
  requireLocalCouch,
  resolveDatasyncRemoteHost,
  throwRemoteResponseError,
} from "#database/server/utils/datasync-remote";

interface CompareDocsPayload {
  host: string;
  username: string;
  password: string;
  dbName: string;
  page?: number;
  pageSize?: number;
  search?: string;
  /** Only these statuses are listed (and paginated). Empty or missing means all. */
  statuses?: string[];
}

const COMPARE_STATUSES = [
  "local-only",
  "remote-only",
  "both-same-rev",
  "both-different-rev",
] as const;

interface AllDocsRow {
  id: string;
  key: string;
  value?: {
    rev?: string;
  };
}

const fetchRemoteAllDocs = async (
  baseUrl: string,
  authHeader: string,
  dbName: string,
  runtimeConfig: Record<string, unknown>,
): Promise<AllDocsRow[]> => {
  const response = await datasyncRemoteFetch(
    `${baseUrl}/${encodeURIComponent(dbName)}/_all_docs`,
    {
      headers: {
        Authorization: authHeader,
      },
      timeoutMs: 15_000,
    },
    runtimeConfig,
    "compare-docs",
  );

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    throwRemoteResponseError(response, "compare-docs");
  }

  const payload = await readRemoteJson<{ rows?: unknown }>(response, "compare-docs");
  return Array.isArray(payload?.rows) ? (payload.rows as AllDocsRow[]) : [];
};

const fetchLocalAllDocs = async (
  baseUrl: string,
  authHeader: string,
  dbName: string,
): Promise<AllDocsRow[]> => {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/${encodeURIComponent(dbName)}/_all_docs`, {
      headers: {
        Authorization: authHeader,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: "Local CouchDB could not be reached.",
    });
  }

  if (response.status === 404) {
    return [];
  }

  if (!response.ok) {
    throw createError({
      statusCode: response.status,
      statusMessage: "Local CouchDB request failed.",
    });
  }

  const payload = await readLocalJson<{ rows?: unknown }>(response);
  return Array.isArray(payload?.rows) ? (payload.rows as AllDocsRow[]) : [];
};

export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const runtimeConfig = useRuntimeConfig();
  const { url: localCouchUrl, auth: localAdminAuth } = requireLocalCouch(runtimeConfig);

  const body = (await readBody(event)) as CompareDocsPayload | null;

  if (!body) {
    throw createError({ statusCode: 400, statusMessage: "Missing request body." });
  }

  const host = typeof body.host === "string" ? body.host : "";
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const dbName = typeof body.dbName === "string" ? body.dbName : "";
  const page = typeof body.page === "number" ? body.page : 1;
  const pageSize = typeof body.pageSize === "number" ? body.pageSize : 50;
  const search = typeof body.search === "string" ? body.search.trim() : "";

  const statuses = Array.isArray(body.statuses)
    ? body.statuses.filter((status): status is (typeof COMPARE_STATUSES)[number] =>
        (COMPARE_STATUSES as readonly string[]).includes(status),
      )
    : [];

  const normalizedHost = resolveDatasyncRemoteHost(host, runtimeConfig);

  if (!username || !password) {
    throw createError({
      statusCode: 400,
      statusMessage: "Username and password are required.",
    });
  }

  if (!dbName) {
    throw createError({
      statusCode: 400,
      statusMessage: "Database name is required.",
    });
  }

  const remoteAuthHeader = `Basic ${Buffer.from(
    `${username}:${password}`,
  ).toString("base64")}`;
  const localAuthHeader = `Basic ${localAdminAuth}`;

  const [remoteRows, localRows] = await Promise.all([
    fetchRemoteAllDocs(normalizedHost, remoteAuthHeader, dbName, runtimeConfig),
    fetchLocalAllDocs(localCouchUrl, localAuthHeader, dbName),
  ]);

  const remoteMap = new Map(
    remoteRows.map((row) => [row.id, row.value?.rev ?? null]),
  );
  const localMap = new Map(
    localRows.map((row) => [row.id, row.value?.rev ?? null]),
  );

  const allIds = new Set([...remoteMap.keys(), ...localMap.keys()]);
  const searchLower = search ? search.toLowerCase() : "";

  // Everything that matches the search; the status counts are taken from this set.
  const searchMatches = Array.from(allIds)
    .filter((id) => (searchLower ? id.toLowerCase().includes(searchLower) : true))
    .map((id) => {
      const remoteRev = remoteMap.get(id) ?? null;
      const localRev = localMap.get(id) ?? null;

      let status = "both-different-rev";
      if (remoteRev && localRev) {
        status = remoteRev === localRev ? "both-same-rev" : "both-different-rev";
      } else if (localRev) {
        status = "local-only";
      } else if (remoteRev) {
        status = "remote-only";
      }

      return {
        id,
        localRev,
        remoteRev,
        status,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const counts = searchMatches.reduce(
    (acc, entry) => {
      acc[entry.status] = (acc[entry.status] || 0) + 1;
      return acc;
    },
    {
      "local-only": 0,
      "remote-only": 0,
      "both-same-rev": 0,
      "both-different-rev": 0,
    } as Record<string, number>,
  );

  // Filter before paginating, otherwise a page holds mostly rows the filter hides.
  const entries = statuses.length
    ? searchMatches.filter((entry) => statuses.includes(entry.status as never))
    : searchMatches;

  const total = entries.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = (safePage - 1) * pageSize;
  const end = start + pageSize;

  return {
    page: safePage,
    pageSize,
    total,
    totalPages,
    counts,
    entries: entries.slice(start, end),
  };
});
