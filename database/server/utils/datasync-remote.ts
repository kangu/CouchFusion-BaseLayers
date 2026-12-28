/**
 * Server-side helpers shared by the datasync API routes:
 *  - admin session plus a same-origin guard for every mutating POST endpoint;
 *  - resolution of the configured remote-host allowlist;
 *  - validated, generic-error remote requests (never echoes upstream bodies or credentials);
 *  - local CouchDB configuration lookup.
 */
import { createError, getHeader, type H3Event, useRuntimeConfig } from "#database/http";
import { assertAdminSession } from "#auth/server/utils/assert-admin-session";
import { validateRemoteHost } from "#database/utils/remote-host";
import {
    RemoteFetchError,
    remoteErrorLogFields,
    remoteFetch,
    validateRemoteDestination,
    type RemoteFetchInit,
} from "#database/utils/remote-fetch";

export interface DatasyncRuntimeConfig {
    couchUrl?: unknown;
    datasync?: { allowedHosts?: unknown };
    [key: string]: unknown;
}

const sameOriginError = () =>
    createError({ statusCode: 403, statusMessage: "Same-origin request required." });

/**
 * Rejects cross-site mutation requests. Browsers always send `Origin` on POST, and
 * `Sec-Fetch-Site` (when present) must not be cross-site or same-site.
 */
export const assertDatasyncSameOrigin = (event: H3Event): void => {
    const secFetchSite = getHeader(event, "sec-fetch-site")?.trim().toLowerCase();
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
        throw sameOriginError();
    }

    const origin = getHeader(event, "origin")?.trim();
    const host = getHeader(event, "host")?.trim();
    if (!origin || !host) {
        throw sameOriginError();
    }

    const forwardedProto = getHeader(event, "x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    let protocol = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : "";
    if (!protocol) {
        const nodeRequest = (event as unknown as { node?: { req?: { socket?: { encrypted?: boolean } } } }).node?.req;
        protocol = nodeRequest?.socket?.encrypted ? "https" : "http";
    }

    let originUrl: URL;
    let expectedUrl: URL;
    try {
        originUrl = new URL(origin);
        expectedUrl = new URL(`${protocol}://${host}`);
    } catch {
        throw sameOriginError();
    }
    if (origin !== originUrl.origin || originUrl.origin !== expectedUrl.origin) {
        throw sameOriginError();
    }
};

/** Admin session; pass `{ mutation: true }` for state-changing POST routes. */
export const assertDatasyncAdmin = async (event: H3Event, options: { mutation?: boolean } = {}) => {
    const session = await assertAdminSession(event);
    if (options.mutation) {
        assertDatasyncSameOrigin(event);
    }
    return session;
};

/** The runtime-config allowlist, with an env fallback for direct/test runtime setups. */
export const getDatasyncAllowedHosts = (runtimeConfig?: DatasyncRuntimeConfig): unknown => {
    const config = (runtimeConfig ?? (useRuntimeConfig() as DatasyncRuntimeConfig))?.datasync;
    const configured = config && Object.prototype.hasOwnProperty.call(config, "allowedHosts") ? config.allowedHosts : undefined;
    if (configured !== undefined && configured !== null) {
        if (typeof configured === "string" && configured.trim() === "" && process.env.NUXT_DATASYNC_ALLOWED_HOSTS) {
            return process.env.NUXT_DATASYNC_ALLOWED_HOSTS;
        }
        return configured;
    }
    return process.env.NUXT_DATASYNC_ALLOWED_HOSTS ?? "";
};

/** Validates the remote host syntax and allowlist, throwing a 400 on failure. */
export const resolveDatasyncRemoteHost = (rawHost: unknown, runtimeConfig?: DatasyncRuntimeConfig): string => {
    const result = validateRemoteHost(typeof rawHost === "string" ? rawHost : "", getDatasyncAllowedHosts(runtimeConfig));
    if (!result.ok) {
        throw createError({ statusCode: 400, statusMessage: result.statusMessage });
    }
    return result.url;
};

export const requireLocalCouch = (runtimeConfig?: DatasyncRuntimeConfig): { url: string; auth: string } => {
    const config = runtimeConfig ?? (useRuntimeConfig() as DatasyncRuntimeConfig);
    const url = typeof config.couchUrl === "string" ? config.couchUrl.replace(/\/+$/, "") : "";
    const auth = process.env.COUCHDB_ADMIN_AUTH;
    if (!url || !auth) {
        throw createError({ statusCode: 500, statusMessage: "Local CouchDB configuration missing." });
    }
    return { url, auth };
};

export const logDatasyncRemoteFailure = (context: string, error: unknown): void => {
    console.error(`[datasync:${context}] remote request failed`, remoteErrorLogFields(error));
};

/** Generic HTTP error for a failed remote fetch; details are only logged server-side. */
export const remoteFetchHttpError = (error: unknown): Error => {
    if (error instanceof RemoteFetchError) {
        switch (error.code) {
            case "invalid-url":
                return createError({ statusCode: 400, statusMessage: "The remote address is not valid." });
            case "host-not-allowed":
                return createError({ statusCode: 400, statusMessage: "The remote host is not permitted." });
            case "blocked-address":
                return createError({ statusCode: 400, statusMessage: "The remote address is not permitted." });
            case "too-large":
                return createError({ statusCode: 502, statusMessage: "The remote server response was too large." });
            case "redirect":
                return createError({ statusCode: 502, statusMessage: "The remote server returned an unexpected redirect." });
            case "timeout":
                return createError({ statusCode: 504, statusMessage: "The remote server did not answer in time." });
            case "aborted":
                return createError({ statusCode: 502, statusMessage: "The remote request was cancelled." });
            case "dns":
            case "network":
                return createError({ statusCode: 502, statusMessage: "The remote server could not be reached." });
        }
    }
    return createError({ statusCode: 502, statusMessage: "The remote server request failed." });
};

export type DatasyncRemoteInit = Omit<RemoteFetchInit, "allowedHosts" | "deps">;

/** Safe remote request: allowlist, DNS pinning, blocked address ranges, no redirects, bounded body. */
export const datasyncRemoteFetch = async (
    url: string,
    init: DatasyncRemoteInit,
    runtimeConfig: DatasyncRuntimeConfig | undefined,
    context: string,
): Promise<Response> => {
    try {
        return await remoteFetch(url, { ...init, allowedHosts: getDatasyncAllowedHosts(runtimeConfig) });
    } catch (error) {
        logDatasyncRemoteFailure(context, error);
        throw remoteFetchHttpError(error);
    }
};

/** Preflight destination validation for CouchDB-side replication jobs. */
export const assertDatasyncRemoteDestination = async (
    url: string,
    runtimeConfig: DatasyncRuntimeConfig | undefined,
    context: string,
): Promise<void> => {
    try {
        await validateRemoteDestination(url, getDatasyncAllowedHosts(runtimeConfig));
    } catch (error) {
        logDatasyncRemoteFailure(context, error);
        throw remoteFetchHttpError(error);
    }
};

/** Throws a generic 502 error for a non-OK remote response (never includes its body). */
export const throwRemoteResponseError = (response: Response, context: string): never => {
    console.error(`[datasync:${context}] remote server returned HTTP ${response.status}`);
    if (response.status === 401 || response.status === 403) {
        throw createError({
            statusCode: 502,
            statusMessage: "The remote server refused the username or password.",
        });
    }
    throw createError({
        statusCode: 502,
        statusMessage: `The remote server returned an error (HTTP ${response.status}).`,
    });
};

/** Parses a buffered remote JSON body; malformed answers become a generic 502. */
export const readRemoteJson = async <T>(response: Response, context: string): Promise<T> => {
    try {
        return (await response.json()) as T;
    } catch (error) {
        console.error(`[datasync:${context}] remote server returned invalid JSON`, remoteErrorLogFields(error));
        throw createError({ statusCode: 502, statusMessage: "The remote server returned an invalid response." });
    }
};

/** Parses a local CouchDB JSON body without echoing upstream details to the client. */
export const readLocalJson = async <T>(response: Response): Promise<T> => {
    try {
        return (await response.json()) as T;
    } catch {
        throw createError({ statusCode: 502, statusMessage: "Local CouchDB returned an invalid response." });
    }
};
