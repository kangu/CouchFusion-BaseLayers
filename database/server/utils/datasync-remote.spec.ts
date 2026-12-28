import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "#database/http";
import { RemoteFetchError } from "#database/utils/remote-fetch";
import { REMOTE_HOST_ALLOWLIST_ERROR, REMOTE_HOST_ERROR } from "#database/utils/remote-host";

vi.mock("#auth/server/utils/assert-admin-session", () => ({
    assertAdminSession: vi.fn(async () => ({ user: "admin" })),
}));

import { assertAdminSession } from "#auth/server/utils/assert-admin-session";
import {
    assertDatasyncAdmin,
    assertDatasyncRemoteDestination,
    assertDatasyncSameOrigin,
    datasyncRemoteFetch,
    getDatasyncAllowedHosts,
    readLocalJson,
    readRemoteJson,
    remoteFetchHttpError,
    requireLocalCouch,
    resolveDatasyncRemoteHost,
    throwRemoteResponseError,
} from "./datasync-remote";

const makeEvent = (headers: Record<string, string>, encrypted = false) =>
    ({
        node: {
            req: {
                headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])),
                socket: { encrypted },
            },
        },
    }) as unknown as H3Event;

const sameOriginHeaders = {
    origin: "https://app.example.com",
    host: "app.example.com",
    "x-forwarded-proto": "https",
    "sec-fetch-site": "same-origin",
};

const catchError = (fn: () => unknown) => {
    try {
        fn();
    } catch (error) {
        return error as { statusCode?: number; statusMessage?: string };
    }
    throw new Error("Expected the function to throw");
};

const envSnapshot: Record<string, string | undefined> = {
    NUXT_DATASYNC_ALLOWED_HOSTS: process.env.NUXT_DATASYNC_ALLOWED_HOSTS,
    COUCHDB_ADMIN_AUTH: process.env.COUCHDB_ADMIN_AUTH,
};

beforeEach(() => {
    vi.mocked(assertAdminSession).mockClear();
    delete process.env.NUXT_DATASYNC_ALLOWED_HOSTS;
    delete process.env.COUCHDB_ADMIN_AUTH;
});

afterEach(() => {
    for (const [key, value] of Object.entries(envSnapshot)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    vi.restoreAllMocks();
});

describe("assertDatasyncSameOrigin", () => {
    it("accepts a matching origin and same-origin/none fetch metadata", () => {
        expect(() => assertDatasyncSameOrigin(makeEvent(sameOriginHeaders))).not.toThrow();
        expect(() =>
            assertDatasyncSameOrigin(makeEvent({ ...sameOriginHeaders, "sec-fetch-site": "none" })),
        ).not.toThrow();
        expect(() =>
            assertDatasyncSameOrigin(makeEvent({ origin: "https://app.example.com", host: "app.example.com", "x-forwarded-proto": "https" })),
        ).not.toThrow();
    });

    it("rejects missing Origin or Host headers", () => {
        expect(catchError(() => assertDatasyncSameOrigin(makeEvent({ ...sameOriginHeaders, origin: "" })))).toMatchObject({
            statusCode: 403,
            statusMessage: "Same-origin request required.",
        });
        expect(catchError(() => assertDatasyncSameOrigin(makeEvent({ ...sameOriginHeaders, host: "" })))).toMatchObject({
            statusCode: 403,
            statusMessage: "Same-origin request required.",
        });
    });

    it("rejects a mismatched origin", () => {
        expect(catchError(() => assertDatasyncSameOrigin(makeEvent({ ...sameOriginHeaders, origin: "https://evil.example.com" })))).toMatchObject({
            statusCode: 403,
        });
    });

    it("rejects cross-site and same-site fetch metadata", () => {
        for (const site of ["cross-site", "same-site"]) {
            expect(catchError(() => assertDatasyncSameOrigin(makeEvent({ ...sameOriginHeaders, "sec-fetch-site": site })))).toMatchObject({
                statusCode: 403,
            });
        }
    });

    it("uses the forwarded protocol when present and the socket otherwise", () => {
        expect(() =>
            assertDatasyncSameOrigin(
                makeEvent({ origin: "http://app.example.com", host: "app.example.com", "x-forwarded-proto": "http" }),
            ),
        ).not.toThrow();
        expect(() =>
            assertDatasyncSameOrigin(
                makeEvent({ origin: "https://app.example.com", host: "app.example.com", "x-forwarded-proto": "http" }),
            ),
        ).toThrow();
        expect(() =>
            assertDatasyncSameOrigin(makeEvent({ origin: "https://app.example.com", host: "app.example.com" }, true)),
        ).not.toThrow();
        expect(() =>
            assertDatasyncSameOrigin(makeEvent({ origin: "http://app.example.com", host: "app.example.com" }, true)),
        ).toThrow();
    });
});

describe("assertDatasyncAdmin", () => {
    it("requires the admin session and a same-origin check for mutations", async () => {
        await expect(assertDatasyncAdmin(makeEvent({}), { mutation: true })).rejects.toMatchObject({ statusCode: 403 });
        expect(assertAdminSession).toHaveBeenCalledTimes(1);

        await expect(assertDatasyncAdmin(makeEvent(sameOriginHeaders), { mutation: true })).resolves.toEqual({ user: "admin" });
        expect(assertAdminSession).toHaveBeenCalledTimes(2);

        await expect(assertDatasyncAdmin(makeEvent({}))).resolves.toEqual({ user: "admin" });
    });
});

describe("allowlist configuration", () => {
    it("reads runtimeConfig.datasync.allowedHosts and only falls back to env when empty", () => {
        process.env.NUXT_DATASYNC_ALLOWED_HOSTS = "env.example.com";
        expect(getDatasyncAllowedHosts({ datasync: { allowedHosts: "db.example.com" } })).toBe("db.example.com");
        expect(getDatasyncAllowedHosts({ datasync: { allowedHosts: "" } })).toBe("env.example.com");
        expect(getDatasyncAllowedHosts({})).toBe("env.example.com");
        delete process.env.NUXT_DATASYNC_ALLOWED_HOSTS;
        expect(getDatasyncAllowedHosts({})).toBe("");
    });

    it("validates syntax and allowlist together", () => {
        const config = { datasync: { allowedHosts: "db.example.com" } };
        expect(resolveDatasyncRemoteHost("https://db.example.com/", config)).toBe("https://db.example.com");
        expect(catchError(() => resolveDatasyncRemoteHost("https://other.example.com", config))).toMatchObject({
            statusCode: 400,
            statusMessage: REMOTE_HOST_ALLOWLIST_ERROR,
        });
        expect(catchError(() => resolveDatasyncRemoteHost("http://db.example.com", config))).toMatchObject({
            statusCode: 400,
            statusMessage: REMOTE_HOST_ERROR,
        });
        expect(catchError(() => resolveDatasyncRemoteHost(123, config))).toMatchObject({ statusCode: 400 });
    });

    it("requires local CouchDB configuration", () => {
        process.env.COUCHDB_ADMIN_AUTH = "fixture";
        expect(requireLocalCouch({ couchUrl: "http://127.0.0.1:5984/" })).toEqual({
            url: "http://127.0.0.1:5984",
            auth: "fixture",
        });
        delete process.env.COUCHDB_ADMIN_AUTH;
        expect(catchError(() => requireLocalCouch({ couchUrl: "http://127.0.0.1:5984" }))).toMatchObject({
            statusCode: 500,
        });
        process.env.COUCHDB_ADMIN_AUTH = "fixture";
        expect(catchError(() => requireLocalCouch({}))).toMatchObject({ statusCode: 500 });
    });
});

describe("generic remote errors", () => {
    it("maps safe-transport failures to generic HTTP errors", () => {
        expect(remoteFetchHttpError(new RemoteFetchError("invalid-url", "secret"))).toMatchObject({ statusCode: 400 });
        expect(remoteFetchHttpError(new RemoteFetchError("host-not-allowed", "secret"))).toMatchObject({ statusCode: 400 });
        expect(remoteFetchHttpError(new RemoteFetchError("blocked-address", "secret"))).toMatchObject({ statusCode: 400 });
        expect(remoteFetchHttpError(new RemoteFetchError("too-large", "secret"))).toMatchObject({ statusCode: 502 });
        expect(remoteFetchHttpError(new RemoteFetchError("redirect", "secret"))).toMatchObject({ statusCode: 502 });
        expect(remoteFetchHttpError(new RemoteFetchError("timeout", "secret"))).toMatchObject({ statusCode: 504 });
        expect(remoteFetchHttpError(new RemoteFetchError("aborted", "secret"))).toMatchObject({ statusCode: 502 });
        expect(remoteFetchHttpError(new RemoteFetchError("dns", "secret"))).toMatchObject({ statusCode: 502 });
        expect(remoteFetchHttpError(new RemoteFetchError("network", "secret"))).toMatchObject({ statusCode: 502 });
        expect(remoteFetchHttpError(new Error("other secret"))).toMatchObject({ statusCode: 502 });
    });

    it("logs server-side and throws generic errors for failed remote requests", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(
            datasyncRemoteFetch("https://db.example.com/x", {}, { datasync: { allowedHosts: "" } }, "spec"),
        ).rejects.toMatchObject({ statusCode: 400, statusMessage: "The remote host is not permitted." });
        expect(log).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(log.mock.calls[0])).not.toContain("db.example.com");
    });

    it("validates replication destinations without contacting the host", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(
            assertDatasyncRemoteDestination("https://db.example.com/db", { datasync: { allowedHosts: "" } }, "spec"),
        ).rejects.toMatchObject({ statusCode: 400, statusMessage: "The remote host is not permitted." });
        await expect(
            assertDatasyncRemoteDestination("https://127.0.0.1/db", { datasync: { allowedHosts: "127.0.0.1" } }, "spec"),
        ).rejects.toMatchObject({ statusCode: 400, statusMessage: "The remote address is not permitted." });
        expect(log).toHaveBeenCalledTimes(2);
    });

    it("never echoes remote response bodies or invalid JSON details", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        for (const status of [401, 403]) {
            expect(catchError(() => throwRemoteResponseError(new Response("secret", { status }), "spec"))).toMatchObject({
                statusCode: 502,
                statusMessage: "The remote server refused the username or password.",
            });
        }
        expect(catchError(() => throwRemoteResponseError(new Response("secret", { status: 500 }), "spec"))).toMatchObject({
            statusCode: 502,
            statusMessage: "The remote server returned an error (HTTP 500).",
        });
        await expect(readRemoteJson(new Response("not json", { status: 200 }), "spec")).rejects.toMatchObject({
            statusCode: 502,
            statusMessage: "The remote server returned an invalid response.",
        });
        await expect(readLocalJson(new Response("not json", { status: 200 }))).rejects.toMatchObject({
            statusCode: 502,
            statusMessage: "Local CouchDB returned an invalid response.",
        });
        expect(log).toHaveBeenCalledTimes(4);
        expect(JSON.stringify(log.mock.calls)).not.toContain("not json");
    });
});
