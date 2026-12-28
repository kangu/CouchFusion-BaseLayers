import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import {
  assertDatasyncAdmin,
  datasyncRemoteFetch,
  requireLocalCouch,
  resolveDatasyncRemoteHost,
  throwRemoteResponseError,
} from "#database/server/utils/datasync-remote";
import { isValidDbName, isValidDocId } from "#database/utils/conflict-resolution";
import { readConflictLeaves, resolveConflict, type ConflictRequest } from "#database/utils/document-conflicts";

/** Admin-only inspection and reviewed resolution of one document on one server. */
export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const body = await readBody<{
    side: string;
    dbName: string;
    docId: string;
    host?: string;
    username?: string;
    password?: string;
    action: string;
    expected?: string[];
    selectedRev?: string;
    merged?: Record<string, unknown>;
  }>(event);

  if (
    !body ||
    !["local", "remote"].includes(body.side) ||
    !isValidDbName(body.dbName) ||
    !isValidDocId(body.docId)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: "Server, database and ordinary document required.",
    });
  }

  const config = useRuntimeConfig();
  const isRemote = body.side === "remote";
  let base: string;
  let auth: string;
  if (isRemote) {
    base = resolveDatasyncRemoteHost(body.host ?? "", config);
    if (typeof body.username !== "string" || typeof body.password !== "string" || !body.username || !body.password) {
      throw createError({ statusCode: 400, statusMessage: "Username and password are required." });
    }
    auth = Buffer.from(`${body.username}:${body.password}`).toString("base64");
  } else {
    const local = requireLocalCouch(config);
    base = local.url;
    auth = local.auth;
  }

  const db = `${base}/${encodeURIComponent(body.dbName)}`;
  const doc = `${db}/${encodeURIComponent(body.docId)}`;
  const request: ConflictRequest = async (suffix, init) => {
    const url = suffix === "/_bulk_docs" ? `${db}/_bulk_docs` : `${doc}${suffix}`;
    const headers = {
      Accept: "application/json",
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    };
    let response: Response;
    if (isRemote) {
      response = await datasyncRemoteFetch(
        url,
        {
          ...(init?.method !== undefined ? { method: init.method } : {}),
          headers,
          ...(init?.body !== undefined ? { body: init.body } : {}),
          timeoutMs: 30_000,
        },
        config,
        "doc-conflicts",
      );
    } else {
      try {
        response = await fetch(url, {
          ...(init?.method !== undefined ? { method: init.method } : {}),
          headers,
          ...(init?.body !== undefined ? { body: init.body } : {}),
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        throw createError({ statusCode: 502, statusMessage: "Local CouchDB could not be reached." });
      }
    }
    if (!response.ok) {
      if (isRemote) {
        if (response.status === 409) {
          throw createError({ statusCode: 409, statusMessage: "Revisions changed. Refresh and review again." });
        }
        throwRemoteResponseError(response, "doc-conflicts");
      }
      throw createError({
        statusCode: response.status,
        statusMessage:
          response.status === 409
            ? "Revisions changed. Refresh and review again."
            : "CouchDB request failed. Refresh to inspect current state.",
      });
    }
    try {
      return await response.json();
    } catch {
      throw createError({ statusCode: 502, statusMessage: "CouchDB returned an invalid response." });
    }
  };

  if (body.action === "inspect") return { leaves: await readConflictLeaves(request) };
  if (
    body.action !== "resolve" ||
    !Array.isArray(body.expected) ||
    !body.expected.every((rev: unknown) => typeof rev === "string") ||
    typeof body.selectedRev !== "string" ||
    (body.merged !== undefined &&
      (!body.merged || typeof body.merged !== "object" || Array.isArray(body.merged)))
  ) {
    throw createError({ statusCode: 400, statusMessage: "Invalid resolution request." });
  }
  try {
    return await resolveConflict(request, body.expected, body.selectedRev, body.merged);
  } catch (error: any) {
    throw createError({ statusCode: error.statusCode ?? 409, statusMessage: error.message });
  }
});
