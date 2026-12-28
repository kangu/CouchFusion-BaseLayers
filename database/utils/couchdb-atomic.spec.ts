import { afterEach, describe, expect, it, vi } from "vitest";
import { getDocumentStrict, updateDocumentAtomically } from "./couchdb";

const config = { baseUrl: "http://couch.test", adminAuth: "fixture-auth" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.restoreAllMocks());

describe("updateDocumentAtomically", () => {
  it("creates a missing document without a _rev", async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (method === "GET") return json({ error: "not_found", reason: "missing" }, 404);
      return json({ ok: true, id: "counter", rev: "1-a" }, 201);
    });

    const result = await updateDocumentAtomically<{ _id: string; count: number }>(
      "limits",
      "counter",
      () => ({ _id: "counter", count: 1 }),
      {},
      config,
    );

    expect(result).toEqual({ _id: "counter", count: 1, _rev: "1-a" });
    expect(requests.map((request) => request.method)).toEqual(["GET", "PUT"]);
    expect(requests[0]!.url).toBe("http://couch.test/limits/counter");
    expect(JSON.parse(requests[1]!.body!)).toEqual({ _id: "counter", count: 1 });
  });

  it("re-reads and retries on a write conflict", async () => {
    let reads = 0;
    const bodies: Array<{ _rev?: string; count: number }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if ((init?.method ?? "GET") === "GET") {
        reads += 1;
        // Another process wrote count 1 before our initial read, then count 2 before our retry.
        return json(reads === 1
          ? { _id: "counter", _rev: "1-a", count: 1 }
          : { _id: "counter", _rev: "2-b", count: 2 });
      }
      bodies.push(JSON.parse(String(init?.body)));
      return bodies.length === 1
        ? json({ error: "conflict", reason: "Document update conflict." }, 409)
        : json({ ok: true, id: "counter", rev: "3-c" }, 201);
    });

    const result = await updateDocumentAtomically<{ _id: string; _rev?: string; count: number }>(
      "limits",
      "counter",
      (current) => (current ? { ...current, count: current.count + 1 } : null),
      { retryDelayMs: 0 },
      config,
    );

    expect(reads).toBe(2);
    expect(bodies).toEqual([
      { _id: "counter", _rev: "1-a", count: 2 },
      { _id: "counter", _rev: "2-b", count: 3 },
    ]);
    expect(result).toMatchObject({ count: 3, _rev: "3-c" });
  });

  it("skips the write when mutate returns null", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      expect(init?.method ?? "GET").toBe("GET");
      return json({ _id: "counter", _rev: "1-a", count: 0 });
    });

    const result = await updateDocumentAtomically(
      "limits",
      "counter",
      () => null,
      {},
      config,
    );

    expect(result).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails after repeated conflicts and surfaces non-conflict errors", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if ((init?.method ?? "GET") === "GET") return json({ _id: "counter", _rev: "1-a" });
      return json({ error: "conflict", reason: "conflict" }, 409);
    });
    await expect(
      updateDocumentAtomically("limits", "counter", () => ({ _id: "counter" }), { maxAttempts: 2 }, config),
    ).rejects.toThrow(/too many attempts/);

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ error: "unauthorized", reason: "bad auth" }, 401));
    await expect(getDocumentStrict("limits", "counter", config)).rejects.toThrow(/unauthorized/);
  });
});
