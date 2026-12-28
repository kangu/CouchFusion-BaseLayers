import { createError, defineEventHandler, readBody, useRuntimeConfig } from "#database/http";
import {
  assertDatasyncAdmin,
  assertDatasyncRemoteDestination,
  requireLocalCouch,
  resolveDatasyncRemoteHost,
} from "#database/server/utils/datasync-remote";

interface ReplicatePayload {
  host: string;
  username: string;
  password: string;
  dbName: string;
  direction?: "down" | "up";
}

type ReplicationDirection = "down" | "up";

const buildReplicatorId = (
  dbName: string,
  direction: ReplicationDirection,
): string => {
  return `datasync-${direction}-${dbName}`;
};

const localCouchRequest = async (url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: "Local CouchDB could not be reached.",
    });
  }
};

/**
 * Creates or updates the local `_replicator` job for one remote server.
 *
 * CouchDB needs the endpoint credentials to run the replication, so the Basic
 * auth header is stored in the local admin-only `_replicator` document (the same
 * place CouchDB expects it). The document is never returned by the datasync API
 * and its credentials never appear in logged or client-facing errors.
 */
export default defineEventHandler(async (event) => {
  await assertDatasyncAdmin(event, { mutation: true });

  const runtimeConfig = useRuntimeConfig();
  const { url: localCouchUrl, auth: localAdminAuth } = requireLocalCouch(runtimeConfig);

  const body = (await readBody(event)) as ReplicatePayload | null;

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

  // CouchDB (not this process) will connect to the remote side; still validate the
  // destination (allowlist, DNS, blocked address ranges) before persisting a job.
  await assertDatasyncRemoteDestination(normalizedHost, runtimeConfig, "replicate");

  const remoteDbUrl = `${normalizedHost}/${encodeURIComponent(dbName)}`;
  const localDbUrl = `${localCouchUrl}/${encodeURIComponent(dbName)}`;
  const remoteAuthHeader = `Basic ${Buffer.from(
    `${username}:${password}`,
  ).toString("base64")}`;
  const localAuthHeader = `Basic ${localAdminAuth}`;
  const replicatorId = buildReplicatorId(dbName, direction);

  const source =
    direction === "up"
      ? {
          url: localDbUrl,
          headers: {
            Authorization: localAuthHeader,
          },
        }
      : {
          url: remoteDbUrl,
          headers: {
            Authorization: remoteAuthHeader,
          },
        };
  const target =
    direction === "up"
      ? {
          url: remoteDbUrl,
          headers: {
            Authorization: remoteAuthHeader,
          },
        }
      : {
          url: localDbUrl,
          headers: {
            Authorization: localAuthHeader,
          },
        };

  const replicatorDoc = {
    _id: replicatorId,
    source,
    target,
    create_target: true,
  };

  const authHeader = `Basic ${localAdminAuth}`;

  const existingResponse = await localCouchRequest(
    `${localCouchUrl}/_replicator/${encodeURIComponent(replicatorId)}`,
    {
      headers: {
        Authorization: authHeader,
      },
    },
  );

  if (existingResponse.ok) {
    let existingDoc: { _rev?: string };
    try {
      existingDoc = (await existingResponse.json()) as { _rev?: string };
    } catch {
      throw createError({
        statusCode: 502,
        statusMessage: "Local CouchDB returned an invalid response.",
      });
    }
    if (typeof existingDoc?._rev !== "string") {
      throw createError({
        statusCode: 502,
        statusMessage: "Local CouchDB returned an invalid replication job.",
      });
    }
    const updateResponse = await localCouchRequest(
      `${localCouchUrl}/_replicator/${encodeURIComponent(replicatorId)}`,
      {
        method: "PUT",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...replicatorDoc,
          _rev: existingDoc._rev,
        }),
      },
    );

    if (!updateResponse.ok) {
      console.error(`[datasync:replicate] local CouchDB returned HTTP ${updateResponse.status} updating the job`);
      throw createError({
        statusCode: 502,
        statusMessage: "Failed to update replication job.",
      });
    }

    return {
      id: replicatorId,
      updated: true,
      requestedAt: new Date().toISOString(),
    };
  }

  if (existingResponse.status !== 404) {
    console.error(`[datasync:replicate] local CouchDB returned HTTP ${existingResponse.status} reading the job`);
    throw createError({
      statusCode: 502,
      statusMessage: "Failed to read replication job.",
    });
  }

  const createResponse = await localCouchRequest(`${localCouchUrl}/_replicator`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(replicatorDoc),
  });

  if (!createResponse.ok) {
    console.error(`[datasync:replicate] local CouchDB returned HTTP ${createResponse.status} creating the job`);
    throw createError({
      statusCode: 502,
      statusMessage: "Failed to create replication job.",
    });
  }

  return {
    id: replicatorId,
    created: true,
    requestedAt: new Date().toISOString(),
  };
});
