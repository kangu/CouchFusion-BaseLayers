import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import {
  assertDatasyncAdmin,
  requireLocalCouch,
  resolveDatasyncRemoteHost,
} from "#database/server/utils/datasync-remote";
import {
  fetchLocalDocument,
  fetchRemoteDocument,
  putLocalDocument,
  putRemoteDocument,
} from "#database/server/utils/datasync-doc";

interface SyncDocPayload {
  host: string;
  username: string;
  password: string;
  dbName: string;
  docId: string;
  mode: "safe" | "force";
}

export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const runtimeConfig = useRuntimeConfig();
  const { url: localCouchUrl, auth: localAdminAuth } = requireLocalCouch(runtimeConfig);

  const body = (await readBody(event)) as SyncDocPayload | null;

  if (!body) {
    throw createError({ statusCode: 400, statusMessage: "Missing request body." });
  }

  const host = typeof body.host === "string" ? body.host : "";
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  const dbName = typeof body.dbName === "string" ? body.dbName : "";
  const docId = typeof body.docId === "string" ? body.docId : "";
  const mode = body.mode === "force" ? "force" : "safe";

  const normalizedHost = resolveDatasyncRemoteHost(host, runtimeConfig);

  if (!username || !password) {
    throw createError({
      statusCode: 400,
      statusMessage: "Username and password are required.",
    });
  }

  if (!dbName || !docId) {
    throw createError({
      statusCode: 400,
      statusMessage: "Database name and document id are required.",
    });
  }

  const remoteAuthHeader = `Basic ${Buffer.from(
    `${username}:${password}`,
  ).toString("base64")}`;
  const localAuthHeader = `Basic ${localAdminAuth}`;

  const sourceDoc = await fetchLocalDocument(
    localCouchUrl,
    localAuthHeader,
    dbName,
    docId,
  );

  if (!sourceDoc) {
    throw createError({
      statusCode: 404,
      statusMessage: "Local document not found.",
    });
  }

  const targetDoc = await fetchRemoteDocument(
    normalizedHost,
    remoteAuthHeader,
    dbName,
    docId,
    runtimeConfig,
    "sync-up",
  );

  if (!targetDoc) {
    const payload = { ...sourceDoc } as Record<string, unknown>;
    delete payload._rev;
    const result = await putRemoteDocument(
      normalizedHost,
      remoteAuthHeader,
      dbName,
      docId,
      payload,
      runtimeConfig,
      "sync-up",
    );
    return {
      status: "created",
      result,
    };
  }

  const sourceRev = sourceDoc._rev;
  const targetRev = targetDoc._rev;

  if (mode === "safe" && sourceRev !== targetRev) {
    throw createError({
      statusCode: 409,
      statusMessage: "Conflict detected.",
      data: {
        sourceRev,
        targetRev,
      },
    });
  }

  const payload = { ...sourceDoc, _rev: targetRev } as Record<string, unknown>;
  const result = await putRemoteDocument(
    normalizedHost,
    remoteAuthHeader,
    dbName,
    docId,
    payload,
    runtimeConfig,
    "sync-up",
  );

  return {
    status: mode === "force" ? "overwritten" : "synced",
    result,
  };
});
