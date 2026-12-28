import { beforeEach, describe, expect, it, vi } from "vitest";

const docStore = new Map<string, any>();

vi.mock("#database/utils/couchdb", () => ({
  getDocumentStrict: async (db: string, id: string) => {
    const doc = docStore.get(`${db}/${id}`);
    return doc ? { ...doc } : null;
  },
  updateDocumentAtomically: async (
    db: string,
    id: string,
    mutate: (current: any | null) => any | null | Promise<any | null>,
  ) => {
    const storeKey = `${db}/${id}`;
    const current = docStore.get(storeKey) ?? null;
    const next = await mutate(current ? { ...current } : null);
    if (!next) return null;
    const revision = (Number(String(current?._rev ?? "0").split("-")[0]) || 0) + 1;
    const saved = { ...next, _id: id, _rev: `${revision}-test` };
    docStore.set(storeKey, saved);
    return { ...saved };
  },
  deleteDocument: async (db: string, id: string, rev: string) => {
    const storeKey = `${db}/${id}`;
    const doc = docStore.get(storeKey);
    if (!doc) throw new Error("CouchDB delete error: not_found - missing");
    if (doc._rev !== rev) throw new Error("CouchDB delete error: conflict - conflict");
    docStore.delete(storeKey);
    return { ok: true };
  },
  getAllDocs: async (db: string, query: { include_docs?: boolean } = {}) => {
    const prefix = `${db}/`;
    return {
      rows: [...docStore.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([, doc]) => ({ id: doc._id, key: doc._id, ...(query.include_docs ? { doc: { ...doc } } : {}) })),
    };
  },
}));

import { clientAddress, createFailureCounter } from "./login-limits";

type AddressEvent = Parameters<typeof clientAddress>[0];

// Minimal H3 v1 event shape consumed by getPeerAddress/getRequestHeader.
const testRequest = (options: { headers?: Record<string, string>; peer?: string | null } = {}) => ({
  event: {
    node: {
      req: {
        headers: options.headers ?? {},
        socket: options.peer ? { remoteAddress: options.peer } : undefined,
      },
    },
  } as unknown as AddressEvent,
});

const counterOptions = { kind: "test", max: 3, windowMs: 1000, database: () => "test-limits" };

beforeEach(() => {
  docStore.clear();
  delete (globalThis as any).useRuntimeConfig;
});

describe("createFailureCounter", () => {
  it("blocks a key at `max` failures within the window, and only that key", async () => {
    const counter = createFailureCounter(counterOptions);
    expect([await counter.fail("a", 0), await counter.fail("a", 10), await counter.blocked("a", 20)]).toEqual([1, 2, false]);
    expect(await counter.fail("a", 30)).toBe(3);
    expect(await counter.blocked("a", 40)).toBe(true);
    expect(await counter.blocked("b", 40)).toBe(false);
  });

  it("forgets failures once the window has passed, or on reset", async () => {
    const counter = createFailureCounter({ ...counterOptions, max: 2 });
    await counter.fail("a", 0);
    await counter.fail("a", 1);
    expect(await counter.blocked("a", 999)).toBe(true);
    expect(await counter.blocked("a", 1000)).toBe(false);
    expect(await counter.fail("a", 1000)).toBe(1);
    await counter.fail("a", 1001);
    await counter.reset("a");
    expect(await counter.blocked("a", 1002)).toBe(false);
    expect(await counter.fail("a", 1003)).toBe(1);
  });

  it("prunes expired documents when blocked and clears the store for tests", async () => {
    const counter = createFailureCounter({ ...counterOptions, max: 1 });
    await counter.fail("a", 0);
    await counter.fail("b", 0);
    expect(docStore.size).toBe(2);
    expect(await counter.blocked("a", 1000)).toBe(false);
    expect(docStore.size).toBe(1);
    await counter.clear();
    expect(docStore.size).toBe(0);
  });

  it("stores hashed keys rather than raw usernames or addresses", async () => {
    const counter = createFailureCounter(counterOptions);
    await counter.fail("203.0.113.10", 0);
    const [key, doc] = [...docStore.entries()][0]!;
    expect(key).not.toContain("203.0.113.10");
    expect(JSON.stringify(doc)).not.toContain("203.0.113.10");
    expect(doc).toMatchObject({ kind: "test", count: 1 });
  });
});

describe("clientAddress", () => {
  it("uses X-Real-IP behind a loopback proxy and the socket address otherwise", () => {
    (globalThis as any).useRuntimeConfig = () => ({ authTrustedProxies: undefined });
    const proxied = testRequest({ peer: "127.0.0.1", headers: { "x-real-ip": "203.0.113.10" } });
    expect(clientAddress(proxied.event)).toBe("203.0.113.10");

    (globalThis as any).useRuntimeConfig = () => ({ authTrustedProxies: "none" });
    expect(clientAddress(proxied.event)).toBe("127.0.0.1");

    const direct = testRequest({ peer: "198.51.100.7", headers: { "x-real-ip": "203.0.113.10" } });
    expect(clientAddress(direct.event)).toBe("198.51.100.7");
  });
});
