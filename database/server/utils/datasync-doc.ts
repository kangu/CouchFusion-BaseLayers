import { createError } from "#database/http";
import {
    datasyncRemoteFetch,
    readLocalJson,
    readRemoteJson,
    throwRemoteResponseError,
    type DatasyncRuntimeConfig,
} from "#database/server/utils/datasync-remote";

const gone = (status: number, statusMessage: string) => createError({ statusCode: status, statusMessage });

const localRequest = async (url: string, init: RequestInit): Promise<Response> => {
    try {
        return await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    } catch {
        throw createError({ statusCode: 502, statusMessage: "Local CouchDB could not be reached." });
    }
};

export const fetchLocalDocument = async (
    baseUrl: string,
    authHeader: string,
    dbName: string,
    docId: string,
): Promise<Record<string, unknown> | null> => {
    const response = await localRequest(
        `${baseUrl}/${encodeURIComponent(dbName)}/${encodeURIComponent(docId)}`,
        { headers: { Authorization: authHeader } },
    );
    if (response.status === 404) return null;
    if (!response.ok) {
        throw gone(response.status, "Failed to read the local document.");
    }
    return await readLocalJson<Record<string, unknown>>(response);
};

export const putLocalDocument = async (
    baseUrl: string,
    authHeader: string,
    dbName: string,
    docId: string,
    payload: Record<string, unknown>,
): Promise<Record<string, unknown>> => {
    const response = await localRequest(
        `${baseUrl}/${encodeURIComponent(dbName)}/${encodeURIComponent(docId)}`,
        {
            method: "PUT",
            headers: { Authorization: authHeader, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        },
    );
    if (!response.ok) {
        throw gone(response.status, "Failed to write the local document.");
    }
    return await readLocalJson<Record<string, unknown>>(response);
};

export const fetchRemoteDocument = async (
    baseUrl: string,
    authHeader: string,
    dbName: string,
    docId: string,
    runtimeConfig: DatasyncRuntimeConfig | unknown,
    context: string,
): Promise<Record<string, unknown> | null> => {
    const response = await datasyncRemoteFetch(
        `${baseUrl}/${encodeURIComponent(dbName)}/${encodeURIComponent(docId)}`,
        { headers: { Authorization: authHeader }, timeoutMs: 30_000 },
        runtimeConfig as DatasyncRuntimeConfig,
        context,
    );
    if (response.status === 404) return null;
    if (!response.ok) throwRemoteResponseError(response, context);
    return await readRemoteJson<Record<string, unknown>>(response, context);
};

export const putRemoteDocument = async (
    baseUrl: string,
    authHeader: string,
    dbName: string,
    docId: string,
    payload: Record<string, unknown>,
    runtimeConfig: DatasyncRuntimeConfig | unknown,
    context: string,
): Promise<Record<string, unknown>> => {
    const response = await datasyncRemoteFetch(
        `${baseUrl}/${encodeURIComponent(dbName)}/${encodeURIComponent(docId)}`,
        {
            method: "PUT",
            headers: { Authorization: authHeader, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            timeoutMs: 30_000,
        },
        runtimeConfig as DatasyncRuntimeConfig,
        context,
    );
    if (!response.ok) throwRemoteResponseError(response, context);
    return await readRemoteJson<Record<string, unknown>>(response, context);
};
