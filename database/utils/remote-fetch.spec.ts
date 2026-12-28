import { describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
    isBlockedAddress,
    remoteErrorLogFields,
    RemoteFetchError,
    remoteFetch,
    validateRemoteDestination,
    type RemoteFetchDependencies,
} from "./remote-fetch";

const closeServer = async (server: Server) => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
};

const listen = async (handler: (req: IncomingMessage, res: ServerResponse) => void) => {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    return { server, port };
};

const urlFor = (port: number, path = "/db") => `http://sync.ts.net:${port}${path}`;

// A local HTTP server reachable only because the test injects an allowlisted
// resolver and address policy; production never allows loopback destinations.
const localDeps: RemoteFetchDependencies = {
    resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    isAddressAllowed: () => true,
};

describe("isBlockedAddress", () => {
    it("blocks loopback, private, link-local, CGNAT and metadata IPv4 ranges", () => {
        for (const address of [
            "0.0.0.0",
            "10.1.2.3",
            "100.64.0.1",
            "100.127.255.254",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "192.0.0.1",
            "192.0.2.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
        ]) {
            expect(isBlockedAddress(address), address).toBe(true);
        }
    });

    it("allows public IPv4 addresses", () => {
        for (const address of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "100.63.0.1", "100.128.0.1", "172.32.0.1"]) {
            expect(isBlockedAddress(address), address).toBe(false);
        }
    });

    it("blocks IPv6 loopback, local, mapped, NAT64 and transitional ranges", () => {
        for (const address of [
            "::",
            "::1",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "ff02::1",
            "::ffff:127.0.0.1",
            "::ffff:8.8.8.8",
            "::127.0.0.1",
            "64:ff9b::7f00:1",
            "2002::1",
            "2001::1",
            "2001:db8::1",
            "100::1",
        ]) {
            expect(isBlockedAddress(address), address).toBe(true);
        }
    });

    it("allows public IPv6 addresses and fails closed for garbage", () => {
        expect(isBlockedAddress("2606:4700:4700::1111")).toBe(false);
        expect(isBlockedAddress("2001:4860:4860::8888")).toBe(false);
        expect(isBlockedAddress("not-an-address")).toBe(true);
        expect(isBlockedAddress("")).toBe(true);
    });
});

describe("remoteFetch destination validation", () => {
    it("rejects embedded credentials, non-Tailscale http and non-allowlisted hosts", async () => {
        await expect(remoteFetch("https://user:pass@db.example.com", { allowedHosts: "db.example.com" })).rejects.toMatchObject({
            code: "invalid-url",
        });
        await expect(remoteFetch("http://db.example.com", { allowedHosts: "db.example.com" })).rejects.toMatchObject({
            code: "invalid-url",
        });
        await expect(remoteFetch("https://db.example.com", { allowedHosts: "" })).rejects.toMatchObject({
            code: "host-not-allowed",
        });
        await expect(remoteFetch("https://db.example.com", { allowedHosts: "other.example.com" })).rejects.toMatchObject({
            code: "host-not-allowed",
        });
    });

    it("rejects a hostname resolving to a blocked address", async () => {
        const deps: RemoteFetchDependencies = {
            resolve: async () => [{ address: "169.254.169.254", family: 4 }],
        };
        await expect(
            remoteFetch("https://db.example.com", { allowedHosts: "db.example.com", deps }),
        ).rejects.toMatchObject({ code: "blocked-address" });
    });

    it("rejects when any resolved address is blocked", async () => {
        const deps: RemoteFetchDependencies = {
            resolve: async () => [
                { address: "93.184.216.34", family: 4 },
                { address: "10.0.0.5", family: 4 },
            ],
        };
        await expect(
            remoteFetch("https://db.example.com", { allowedHosts: "db.example.com", deps }),
        ).rejects.toMatchObject({ code: "blocked-address" });
    });

    it("rejects a literal blocked IP without DNS", async () => {
        await expect(
            remoteFetch("https://127.0.0.1", { allowedHosts: "127.0.0.1" }),
        ).rejects.toMatchObject({ code: "blocked-address" });
    });

    it("maps resolution failures to dns errors", async () => {
        const deps: RemoteFetchDependencies = {
            resolve: async () => {
                throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
            },
        };
        await expect(
            remoteFetch("https://db.example.com", { allowedHosts: "db.example.com", deps }),
        ).rejects.toMatchObject({ code: "dns" });
        const empty: RemoteFetchDependencies = { resolve: async () => [] };
        await expect(
            remoteFetch("https://db.example.com", { allowedHosts: "db.example.com", deps: empty }),
        ).rejects.toMatchObject({ code: "dns" });
    });

    it("validates a replication destination without issuing a request", async () => {
        let resolved = 0;
        const deps: RemoteFetchDependencies = {
            resolve: async () => {
                resolved += 1;
                return [{ address: "93.184.216.34", family: 4 }];
            },
        };
        await validateRemoteDestination("https://db.example.com/db", "db.example.com", deps);
        expect(resolved).toBe(1);
        await expect(
            validateRemoteDestination("https://db.example.com/db", "other.example.com", deps),
        ).rejects.toMatchObject({ code: "host-not-allowed" });
    });
});

describe("remoteFetch transport", () => {
    it("performs a bounded request and returns a buffered Response", async () => {
        let seen: { method?: string; url?: string; auth?: string; acceptEncoding?: string; body?: string } = {};
        const { server, port } = await listen((req, res) => {
            let body = "";
            req.on("data", (chunk) => (body += chunk));
            req.on("end", () => {
                seen = {
                    method: req.method,
                    url: req.url,
                    auth: req.headers.authorization,
                    acceptEncoding: req.headers["accept-encoding"],
                    body,
                };
                res.writeHead(200, { "content-type": "application/json", "x-test": "ok" });
                res.end(JSON.stringify({ ok: true }));
            });
        });
        try {
            const response = await remoteFetch(urlFor(port, "/db/doc?x=1"), {
                method: "POST",
                headers: { Authorization: "Basic fixture", "Content-Type": "application/json" },
                body: JSON.stringify({ hello: "world" }),
                allowedHosts: 'sync.ts.net',
                deps: localDeps,
                timeoutMs: 5_000,
            });
            expect(response.status).toBe(200);
            expect(response.headers.get("x-test")).toBe("ok");
            expect(await response.json()).toEqual({ ok: true });
            expect(seen).toEqual({
                method: "POST",
                url: "/db/doc?x=1",
                auth: "Basic fixture",
                acceptEncoding: "identity",
                body: JSON.stringify({ hello: "world" }),
            });
        } finally {
            await closeServer(server);
        }
    });

    it("refuses redirects instead of following them", async () => {
        let hits = 0;
        const { server, port } = await listen((_req, res) => {
            hits += 1;
            res.writeHead(302, { location: "https://example.com/elsewhere" });
            res.end();
        });
        try {
            await expect(
                remoteFetch(urlFor(port), { allowedHosts: "sync.ts.net", deps: localDeps }),
            ).rejects.toMatchObject({ code: "redirect", status: 302 });
            expect(hits).toBe(1);
        } finally {
            await closeServer(server);
        }
    });

    it("enforces the response size cap", async () => {
        const { server, port } = await listen((_req, res) => {
            res.writeHead(200, { "content-type": "text/plain" });
            res.end("x".repeat(2048));
        });
        try {
            await expect(
                remoteFetch(urlFor(port), { allowedHosts: "sync.ts.net", deps: localDeps, maxBytes: 128 }),
            ).rejects.toMatchObject({ code: "too-large" });
        } finally {
            await closeServer(server);
        }
    });

    it("times out a server that never answers", async () => {
        const { server, port } = await listen(() => {
            // intentionally never respond
        });
        try {
            await expect(
                remoteFetch(urlFor(port), { allowedHosts: "sync.ts.net", deps: localDeps, timeoutMs: 60 }),
            ).rejects.toMatchObject({ code: "timeout", name: "TimeoutError" });
        } finally {
            await closeServer(server);
        }
    });

    it("honours an already-aborted signal", async () => {
        const { server, port } = await listen((_req, res) => res.end("ok"));
        try {
            const controller = new AbortController();
            controller.abort();
            await expect(
                remoteFetch(urlFor(port), {
                    allowedHosts: "sync.ts.net",
                    deps: localDeps,
                    signal: controller.signal,
                }),
            ).rejects.toMatchObject({ code: "aborted" });
        } finally {
            await closeServer(server);
        }
    });

    it("maps low-level connection errors to network failures", async () => {
        const { server, port } = await listen((_req, res) => res.end("ok"));
        await closeServer(server);
        const deps: RemoteFetchDependencies = {
            resolve: async () => [{ address: "127.0.0.1", family: 4 }],
            isAddressAllowed: () => true,
        };
        await expect(
            remoteFetch(urlFor(port), { allowedHosts: "sync.ts.net", deps, timeoutMs: 2_000 }),
        ).rejects.toMatchObject({ code: "network" });
    });
});

describe("remoteErrorLogFields", () => {
    it("logs only safe metadata, never messages, URLs or credentials", () => {
        const error = new RemoteFetchError("dns", "https://user:secret@db.example.com failed", {
            cause: Object.assign(new Error("secret body"), { code: "ENOTFOUND" }),
        });
        const fields = remoteErrorLogFields(error);
        expect(fields).toEqual({
            name: "RemoteFetchError",
            code: "dns",
            status: undefined,
            causeName: "Error",
            causeCode: "ENOTFOUND",
        });
        expect(JSON.stringify(fields)).not.toContain("secret");
        expect(JSON.stringify(fields)).not.toContain("db.example.com");
    });
});
