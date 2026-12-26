import { createError, readBody, type H3Event, useRuntimeConfig } from "#database/http";
import { assertAdminSession } from "#auth/server/utils/assert-admin-session";
import { normalizeRemoteHost, REMOTE_HOST_ERROR } from "#database/utils/remote-host";
import { ConflictCouchError, createConflictCouch, type ConflictCouch } from "#database/utils/conflict-couch";
import { isValidDbName, isValidDocId, type ConflictSide } from "#database/utils/conflict-resolution";

/**
 * Shared request handling for `/api/datasync/conflicts/*`: admin session, input validation
 * (side, database name, doc id) and the CouchDB client for the chosen side. The local side
 * uses `runtimeConfig.couchUrl` + `COUCHDB_ADMIN_AUTH`; the remote side the connection's
 * address (https, or http for Tailscale) and login, like the other datasync routes.
 */

export interface ConflictRequest {
    body: Record<string, unknown>;
    side: ConflictSide;
    dbName: string;
    docId: string;
    couch: ConflictCouch;
    /** "db.example.com" or "this server". */
    serverLabel: string;
}

const badRequest = (statusMessage: string) => createError({ statusCode: 400, statusMessage });

/**
 * Reads and validates a conflicts request. `needsDoc` requires a valid `docId`.
 */
export const readConflictRequest = async (event: H3Event, options: { needsDoc?: boolean } = {}): Promise<ConflictRequest> => {
    await assertAdminSession(event);

    const raw = await readBody(event).catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw badRequest("Missing request body.");
    const body = raw as Record<string, unknown>;

    const side = body.side === "remote" ? "remote" : body.side === "local" ? "local" : null;
    if (!side) throw badRequest('"side" must be "local" or "remote".');
    if (!isValidDbName(body.dbName)) throw badRequest("A valid database name is required.");
    const dbName = body.dbName;

    let docId = "";
    if (options.needsDoc) {
        if (!isValidDocId(body.docId)) throw badRequest("A valid document id is required (not a _local or reserved id).");
        docId = body.docId;
    }

    if (side === "local") {
        const runtimeConfig = useRuntimeConfig();
        const couchUrl = typeof runtimeConfig.couchUrl === "string" ? runtimeConfig.couchUrl.replace(/\/+$/, "") : "";
        const adminAuth = process.env.COUCHDB_ADMIN_AUTH;
        if (!couchUrl || !adminAuth) {
            throw createError({ statusCode: 500, statusMessage: "Local CouchDB configuration missing." });
        }
        return {
            body,
            side,
            dbName,
            docId,
            couch: createConflictCouch({ side, baseUrl: couchUrl, auth: `Basic ${adminAuth}` }),
            serverLabel: "this server",
        };
    }

    const host = normalizeRemoteHost(typeof body.host === "string" ? body.host : "");
    if (!host) throw badRequest(REMOTE_HOST_ERROR);
    const username = typeof body.username === "string" ? body.username : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!username || !password) throw badRequest("Username and password are required.");
    let serverLabel = host;
    try {
        serverLabel = new URL(host).host;
    } catch {
        // keep the full address
    }
    return {
        body,
        side,
        dbName,
        docId,
        couch: createConflictCouch({ side, baseUrl: host, auth: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` }),
        serverLabel,
    };
};

/**
 * Runs `task` and turns CouchDB failures into readable HTTP errors. A refused CouchDB login
 * answers 502 (not 401), so it is never mistaken for the admin session expiring.
 */
export const withConflictErrors = async <T>(side: ConflictSide, task: () => Promise<T>): Promise<T> => {
    try {
        return await task();
    } catch (error) {
        if (error instanceof ConflictCouchError) {
            const where = side === "remote" ? "The remote server" : "The local CouchDB";
            const { failure } = error;
            if (error.status === 0) {
                throw createError({
                    statusCode: failure.kind === "timeout" ? 504 : 502,
                    statusMessage: `${where} did not answer: ${failure.message}`,
                });
            }
            if (failure.kind === "auth") {
                throw createError({ statusCode: 502, statusMessage: `${where} refused the login. ${failure.message}` });
            }
            throw createError({
                statusCode: error.status === 404 || error.status === 409 ? error.status : 502,
                statusMessage: `${where}: ${failure.message}`,
            });
        }
        throw error;
    }
};
