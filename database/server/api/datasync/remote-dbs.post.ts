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

interface RemoteDbsPayload {
  host: string;
  username: string;
  password: string;
}

const matchesManagedDbName = (name: string, dbLoginPrefix: string): boolean => {
  if (name === "_users") {
    return true;
  }

  // Use an extra "-" to account for staging names and avoid prefix collisions.
  return dbLoginPrefix ? name.startsWith(`${dbLoginPrefix}-`) : false;
};

export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const runtimeConfig = useRuntimeConfig();
  const dbLoginPrefix =
    typeof runtimeConfig.dbLoginPrefix === "string"
      ? runtimeConfig.dbLoginPrefix
      : "";

  const body = (await readBody(event)) as RemoteDbsPayload | null;

  if (!body) {
    throw createError({
      statusCode: 400,
      statusMessage: "Missing request body.",
    });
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

  const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString(
    "base64",
  )}`;

  const remoteResponse = await datasyncRemoteFetch(
    `${normalizedHost}/_all_dbs`,
    {
      headers: {
        Authorization: authHeader,
      },
      timeoutMs: 15_000,
    },
    runtimeConfig,
    "remote-dbs",
  );

  if (!remoteResponse.ok) {
    throwRemoteResponseError(remoteResponse, "remote-dbs");
  }

  const { url: localCouchUrl, auth: localAdminAuth } = requireLocalCouch(runtimeConfig);

  let localResponse: Response;
  try {
    localResponse = await fetch(`${localCouchUrl}/_all_dbs`, {
      headers: {
        Authorization: `Basic ${localAdminAuth}`,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: "Local CouchDB could not be reached.",
    });
  }

  if (!localResponse.ok) {
    throw createError({
      statusCode: localResponse.status,
      statusMessage: "Local CouchDB request failed.",
    });
  }

  const remotePayload = await readRemoteJson<unknown>(remoteResponse, "remote-dbs");
  const localPayload = await readLocalJson<unknown>(localResponse);

  if (!Array.isArray(remotePayload) || !Array.isArray(localPayload)) {
    throw createError({
      statusCode: 502,
      statusMessage: "Unexpected response from CouchDB host.",
    });
  }

  const remoteDatabases = remotePayload.filter((name: unknown): name is string =>
    typeof name === "string" && matchesManagedDbName(name, dbLoginPrefix),
  );
  const localDatabases = localPayload.filter((name: unknown): name is string =>
    typeof name === "string" && matchesManagedDbName(name, dbLoginPrefix),
  );
  const databases = Array.from(new Set([...remoteDatabases, ...localDatabases]))
    .sort((a, b) => a.localeCompare(b));

  return {
    databases,
    remoteDatabases,
    localDatabases,
  };
});
