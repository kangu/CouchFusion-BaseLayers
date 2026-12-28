import { createError, defineEventHandler, getRouterParam, readBody, useRuntimeConfig } from "#database/http";
import {
  assertDatasyncAdmin,
  datasyncRemoteFetch,
  readLocalJson,
  readRemoteJson,
  requireLocalCouch,
  resolveDatasyncRemoteHost,
  throwRemoteResponseError,
} from "#database/server/utils/datasync-remote";

interface DbInfoPayload {
  host: string;
  username: string;
  password: string;
}

interface DbInfoResponse {
  instance_start_time?: string;
  db_name?: string;
  update_seq?: string;
  sizes?: {
    file?: number;
    external?: number;
    active?: number;
  };
  doc_count?: number;
}

const fetchRemoteDbInfo = async (
  baseUrl: string,
  authHeader: string,
  dbName: string,
  runtimeConfig: Record<string, unknown>,
): Promise<DbInfoResponse | null> => {
  const response = await datasyncRemoteFetch(
    `${baseUrl}/${encodeURIComponent(dbName)}`,
    {
      headers: {
        Authorization: authHeader,
      },
      timeoutMs: 15_000,
    },
    runtimeConfig,
    "db-info",
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throwRemoteResponseError(response, "db-info");
  }

  return await readRemoteJson<DbInfoResponse>(response, "db-info");
};

const fetchLocalDbInfo = async (
  baseUrl: string,
  authHeader: string,
  dbName: string,
): Promise<DbInfoResponse | null> => {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/${encodeURIComponent(dbName)}`, {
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
    return null;
  }

  if (!response.ok) {
    throw createError({
      statusCode: response.status,
      statusMessage: "Local CouchDB request failed.",
    });
  }

  return await readLocalJson<DbInfoResponse>(response);
};

export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const runtimeConfig = useRuntimeConfig();
  const { url: localCouchUrl, auth: localAdminAuth } = requireLocalCouch(runtimeConfig);

  const dbName = getRouterParam(event, "db_name");
  if (!dbName) {
    throw createError({ statusCode: 400, statusMessage: "Database name missing." });
  }

  const body = (await readBody(event)) as DbInfoPayload | null;

  if (!body) {
    throw createError({ statusCode: 400, statusMessage: "Missing request body." });
  }

  const host = typeof body.host === "string" ? body.host : "";
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";

  const normalizedHost = resolveDatasyncRemoteHost(host, runtimeConfig);

  if (!username || !password) {
    throw createError({
      statusCode: 400,
      statusMessage: "Username and password are required.",
    });
  }

  const remoteAuthHeader = `Basic ${Buffer.from(
    `${username}:${password}`,
  ).toString("base64")}`;
  const localAuthHeader = `Basic ${localAdminAuth}`;

  const [remoteInfo, localInfo] = await Promise.all([
    fetchRemoteDbInfo(normalizedHost, remoteAuthHeader, dbName, runtimeConfig),
    fetchLocalDbInfo(localCouchUrl, localAuthHeader, dbName),
  ]);

  return {
    remote: remoteInfo,
    local: localInfo,
  };
});
