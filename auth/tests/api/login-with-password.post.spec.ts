import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { listenTestHandler } from "../../../_tests/utils/http";
import type { CouchDBLoginResult } from "#database/utils/couchdb";

// One account: "bv" prefix + "maria", password "right".
const authenticate = vi.fn(async (name: string, password: string): Promise<CouchDBLoginResult> =>
  name === "bvmaria" && password === "right" ? { ok: true, name: "bvmaria" } : { ok: false },
);

const limitState = vi.hoisted(() => ({
  docs: new Map<string, any>(),
  fail: false,
}));

vi.mock("#database/utils/couchdb", () => ({
  authenticate: (name: string, password: string) => authenticate(name, password),
  getDocument: async () => ({ _id: "org.couchdb.user:bvmaria", name: "bvmaria", salt: "s" }),
  getDocumentStrict: async (db: string, id: string) => {
    if (limitState.fail) throw new Error("CouchDB unavailable");
    const doc = limitState.docs.get(`${db}/${id}`);
    return doc ? { ...doc } : null;
  },
  updateDocumentAtomically: async (
    db: string,
    id: string,
    mutate: (current: any | null) => any | null | Promise<any | null>,
  ) => {
    if (limitState.fail) throw new Error("CouchDB unavailable");
    const key = `${db}/${id}`;
    const current = limitState.docs.get(key) ?? null;
    const next = await mutate(current ? { ...current } : null);
    if (!next) return null;
    const revision = (Number(String(current?._rev ?? "0").split("-")[0]) || 0) + 1;
    const saved = { ...next, _id: id, _rev: `${revision}-test` };
    limitState.docs.set(key, saved);
    return { ...saved };
  },
  deleteDocument: async (db: string, id: string, rev: string) => {
    const key = `${db}/${id}`;
    const doc = limitState.docs.get(key);
    if (!doc || doc._rev !== rev) throw new Error("CouchDB delete error: conflict");
    limitState.docs.delete(key);
    return { ok: true };
  },
  getAllDocs: async (db: string, query: { include_docs?: boolean } = {}) => {
    const prefix = `${db}/`;
    return {
      rows: [...limitState.docs.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([, doc]) => ({
          id: doc._id,
          key: doc._id,
          ...(query.include_docs ? { doc: { ...doc } } : {}),
        })),
    };
  },
}));

vi.mock("../../server/utils/session-cookie", () => ({
  issueSessionCookie: async () => true,
}));

let server: Server;
let url = "";
beforeAll(async () => {
  (globalThis as any).useRuntimeConfig = () => ({ dbLoginPrefix: "bv" });
  const handler = (await import("../../server/api/login-with-password.post")).default;
  ({ server, url } = await listenTestHandler(handler));
});
afterAll(() => {
  server.close();
  delete (globalThis as any).useRuntimeConfig;
});
beforeEach(async () => {
  limitState.fail = false;
  await (await import("../../server/utils/login-limits")).resetLoginLimits();
  authenticate.mockClear();
});

const login = (username: string, password: string, address = "203.0.113.10") =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Real-IP": address },
    body: JSON.stringify({ username, password }),
  });

const auditLines = (spy: { mock: { calls: unknown[][] } }): string[] =>
  spy.mock.calls
    .map(([line]) => (typeof line === "string" ? line : ""))
    .filter((line) => line.startsWith("[auth:login-audit]"));

describe("POST /api/login-with-password: limits", () => {
  it("logs in with the right password", async () => {
    expect((await login("maria", "right")).status).toBe(200);
  });

  it("checks the CouchDB session roles even when the user document has no roles", async () => {
    authenticate.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({
      ok: true, name: "foreign-editor", roles: ["editor"],
    });
    expect((await login("foreign-editor", "right")).status).toBe(401);
  });

  it("answers 429 after 5 wrong passwords for a username, without checking the password", async () => {
    for (let i = 0; i < 5; i++) expect((await login("maria", `wrong${i}`)).status).toBe(401);
    authenticate.mockClear();
    // Same username, prefixed spelling and different case: same counter. Even the right password waits.
    for (const name of ["maria", "BVmaria", "Maria"]) {
      const limited = await login(name, "right", "198.51.100.1");
      expect(limited.status).toBe(429);
      expect(limited.headers.get("retry-after")).toBe("900");
    }
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("a successful login resets the username's count", async () => {
    for (let i = 0; i < 4; i++) await login("maria", `wrong${i}`);
    expect((await login("maria", "right")).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login("maria", `again${i}`)).status).toBe(401);
    expect((await login("maria", "right")).status).toBe(200);
  });

  it("answers 429 to an address after 20 wrong passwords across usernames", async () => {
    for (let i = 0; i < 20; i++) {
      // Four misses per username stay under the per-username limit.
      expect((await login(`user${Math.floor(i / 4)}`, "nope", "198.51.100.7")).status).toBe(401);
    }
    expect((await login("maria", "right", "198.51.100.7")).status).toBe(429);
    expect((await login("maria", "right", "203.0.113.99")).status).toBe(200);
  });

  it("ignores a spoofed X-Real-IP when the peer is not a trusted proxy", async () => {
    const original = (globalThis as any).useRuntimeConfig;
    (globalThis as any).useRuntimeConfig = () => ({ dbLoginPrefix: "bv", authTrustedProxies: "none" });
    try {
      for (let i = 0; i < 20; i++) {
        expect((await login(`user${i}`, "nope", `198.51.100.${i + 1}`)).status).toBe(401);
      }
      // Different spoofed headers all map to the loopback socket address.
      expect((await login("maria", "right", "203.0.113.250")).status).toBe(429);
    } finally {
      (globalThis as any).useRuntimeConfig = original;
    }
  });

  it("emits structured audit lines for failed and rate-limited logins", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect((await login("maria", "wrong-secret")).status).toBe(401);
      expect((await login("maria", "right")).status).toBe(200);
      for (let i = 0; i < 5; i++) await login("maria", `bad${i}`);
      expect((await login("maria", "right")).status).toBe(429);

      const lines = auditLines(warn);
      expect(lines.some((line) => line.includes('"outcome":"invalid-credentials"') && line.includes('"status":401'))).toBe(true);
      expect(lines.some((line) => line.includes('"outcome":"rate-limited"') && line.includes('"status":429'))).toBe(true);
      // Credentials and passwords are never written to the audit log.
      expect(lines.join("\n")).not.toContain("wrong-secret");
    } finally {
      warn.mockRestore();
    }
  });

  it("fails closed with 503 when the persistent counter store is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    limitState.fail = true;
    try {
      const response = await login("maria", "right");
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(text).not.toContain("CouchDB unavailable");
      expect(auditLines(warn).some((line) => line.includes('"outcome":"store-error"') && line.includes('"status":503'))).toBe(true);
    } finally {
      limitState.fail = false;
      warn.mockRestore();
      error.mockRestore();
    }
  });
});
