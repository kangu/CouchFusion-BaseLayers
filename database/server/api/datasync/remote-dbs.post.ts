import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import { assertAdminSession } from "#auth/server/utils/assert-admin-session";
import {
  normalizeRemoteHost,
  REMOTE_HOST_ERROR,
} from "#database/utils/remote-host";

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
  await assertAdminSession(event);

  const runtimeConfig = useRuntimeConfig();
  const localCouchUrl =
    typeof runtimeConfig.couchUrl === "string"
      ? runtimeConfig.couchUrl.replace(/\/+$/, "")
      : "";
  const localAdminAuth = process.env.COUCHDB_ADMIN_AUTH;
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

  const normalizedHost = normalizeRemoteHost(host);

  if (!normalizedHost) {
    throw createError({
      statusCode: 400,
      statusMessage: REMOTE_HOST_ERROR,
    });
  }

  if (!username || !password) {
    throw createError({
      statusCode: 400,
      statusMessage: "Username and password are required.",
    });
  }

  const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString(
    "base64",
  )}`;

  // A host that does not resolve or answer is a readable 502, not a bare 500.
  let remoteResponse: Response;
  try {
    remoteResponse = await fetch(`${normalizedHost}/_all_dbs`, {
      headers: {
        Authorization: authHeader,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.name === "TimeoutError"
        ? "it did not answer within 15 seconds"
        : "the address could not be reached";
    throw createError({
      statusCode: 502,
      statusMessage: `No answer from ${new URL(normalizedHost).host}: ${reason}.`,
    });
  }

  if (!remoteResponse.ok) {
    const detail = await remoteResponse.text();
    throw createError({
      statusCode: remoteResponse.status,
      statusMessage: detail || "Remote CouchDB request failed.",
    });
  }

  if (!localCouchUrl || !localAdminAuth) {
    throw createError({
      statusCode: 500,
      statusMessage: "Local CouchDB configuration missing.",
    });
  }

  const localResponse = await fetch(`${localCouchUrl}/_all_dbs`, {
    headers: {
      Authorization: `Basic ${localAdminAuth}`,
    },
  });

  if (!localResponse.ok) {
    const detail = await localResponse.text();
    throw createError({
      statusCode: localResponse.status,
      statusMessage: detail || "Local CouchDB request failed.",
    });
  }

  const remotePayload = await remoteResponse.json();
  const localPayload = await localResponse.json();

  if (!Array.isArray(remotePayload) || !Array.isArray(localPayload)) {
    throw createError({
      statusCode: 502,
      statusMessage: "Unexpected response from CouchDB host.",
    });
  }

  const remoteDatabases = remotePayload.filter((name: string) =>
    matchesManagedDbName(name, dbLoginPrefix)
  );
  const localDatabases = localPayload.filter((name: string) =>
    matchesManagedDbName(name, dbLoginPrefix)
  );
  const databases = Array.from(new Set([...remoteDatabases, ...localDatabases]))
    .sort((a, b) => a.localeCompare(b));

  return {
    databases,
    remoteDatabases,
    localDatabases,
  };
});
