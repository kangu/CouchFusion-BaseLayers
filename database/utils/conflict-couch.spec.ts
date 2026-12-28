import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictCouchError, createConflictCouch, type FetchLike } from "#database/utils/conflict-couch";

vi.mock("./remote-fetch", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./remote-fetch")>();
    return { ...actual, remoteFetch: vi.fn() };
});

import { RemoteFetchError, remoteFetch } from "./remote-fetch";
import type { ResolutionPlan } from "#database/utils/conflict-resolution";

const R = (generation: number, letter: string) => `${generation}-${letter.repeat(32)}`;
const WIN = R(3, "c");
const OTHER = R(3, "a");
const OLDER = R(2, "f");
const MERGED = R(4, "m");
const TOMB_OTHER = R(4, "t");
const TOMB_OLDER = R(3, "u");

type Reply = { status?: number; body?: unknown } | ((init: RequestInit | undefined) => { status?: number; body?: unknown });

/**
 * A scripted fetch: each expected call is "METHOD /path?query" (base URL stripped) with its
 * reply. Calls must happen in this exact order; the log keeps the request bodies.
 */
const scriptedFetch = (script: Array<[string, Reply]>) => {
    const log: Array<{ call: string; body: unknown }> = [];
    let index = 0;
    const fetchMock: FetchLike = async (input, init) => {
        const call = `${init?.method ?? "GET"} ${input.replace("https://couch.test", "")}`;
        const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
        log.push({ call, body });
        const expected = script[index++];
        if (!expected) throw new Error(`Unexpected call: ${call}`);
        expect(call).toBe(expected[0]);
        const reply = typeof expected[1] === "function" ? expected[1](init) : expected[1];
        return new Response(reply.body === undefined ? "" : JSON.stringify(reply.body), { status: reply.status ?? 200 });
    };
    return { fetchMock, log, done: () => expect(index).toBe(script.length) };
};

const client = (fetchMock: FetchLike) =>
    createConflictCouch({ side: "local", baseUrl: "https://couch.test", auth: "Basic eA==", fetch: fetchMock });

const DOC = "/db/page%3Ahome";
const current = (conflicts: string[], rev = WIN) => ({ status: 200, body: { _id: "page:home", _rev: rev, title: "Home", ...(conflicts.length ? { _conflicts: conflicts } : {}) } });

const mergePlan: ResolutionPlan = {
    docId: "page:home",
    mode: "merge",
    baseRev: WIN,
    expectedLeaves: [WIN, OTHER, OLDER],
    write: { body: { title: "Merged" } },
    discard: [OTHER, OLDER],
};

describe("resolve", () => {
    it("verifies, writes on the base, deletes every other leaf in order and re-reads", async () => {
        const { fetchMock, log, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`GET ${DOC}?rev=${WIN}`, { body: { _id: "page:home", _rev: WIN, _attachments: { "a.png": { content_type: "image/png", digest: "md5-A", length: 3, revpos: 1, stub: true } } } }],
            [`PUT ${DOC}`, { status: 201, body: { ok: true, id: "page:home", rev: MERGED } }],
            [`DELETE ${DOC}?rev=${OTHER}`, { body: { ok: true, rev: TOMB_OTHER } }],
            [`DELETE ${DOC}?rev=${OLDER}`, { body: { ok: true, rev: TOMB_OLDER } }],
            [`GET ${DOC}?conflicts=true`, current([], MERGED)],
        ]);
        const result = await client(fetchMock).resolve("db", mergePlan);
        done();
        expect(result).toMatchObject({ status: "resolved", wroteRev: MERGED, winnerRev: MERGED, remaining: [] });
        expect(result.discarded).toEqual([
            { rev: OTHER, ok: true, tombstoneRev: TOMB_OTHER },
            { rev: OLDER, ok: true, tombstoneRev: TOMB_OLDER },
        ]);
        // the PUT carries the merged body, the base _rev and the base attachments as stubs
        expect(log[2]!.body).toEqual({
            title: "Merged",
            _id: "page:home",
            _rev: WIN,
            _attachments: { "a.png": { content_type: "image/png", digest: "md5-A", length: 3, revpos: 1, stub: true } },
        });
    });

    it("skips the write when the body is unchanged (keep winner)", async () => {
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`DELETE ${DOC}?rev=${OTHER}`, { body: { ok: true, rev: TOMB_OTHER } }],
            [`DELETE ${DOC}?rev=${OLDER}`, { body: { ok: true, rev: TOMB_OLDER } }],
            [`GET ${DOC}?conflicts=true`, current([])],
        ]);
        const result = await client(fetchMock).resolve("db", { ...mergePlan, write: null });
        done();
        expect(result).toMatchObject({ status: "resolved", wroteRev: null, winnerRev: WIN });
    });

    it("writes nothing when the leaves changed since the user loaded the doc", async () => {
        const { fetchMock, done } = scriptedFetch([[`GET ${DOC}?conflicts=true`, current([OTHER, R(5, "n")])]]);
        const result = await client(fetchMock).resolve("db", mergePlan);
        done();
        expect(result).toMatchObject({ status: "stale", wroteRev: null, discarded: [], currentLeaves: [WIN, OTHER, R(5, "n")] });
    });

    it("writes nothing when the doc was deleted meanwhile", async () => {
        const { fetchMock, done } = scriptedFetch([[`GET ${DOC}?conflicts=true`, { status: 404, body: { error: "not_found", reason: "deleted" } }]]);
        const result = await client(fetchMock).resolve("db", mergePlan);
        done();
        expect(result.status).toBe("stale");
        expect(result.message).toMatch(/no longer exists/);
    });

    it("stops before deleting anything when the PUT answers 409", async () => {
        const { fetchMock, log, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`GET ${DOC}?rev=${WIN}`, { body: { _id: "page:home", _rev: WIN } }],
            [`PUT ${DOC}`, { status: 409, body: { error: "conflict", reason: "Document update conflict." } }],
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER], R(4, "z"))],
        ]);
        const result = await client(fetchMock).resolve("db", mergePlan);
        done();
        expect(result).toMatchObject({ status: "write-conflict", discarded: [], currentLeaves: [R(4, "z"), OTHER, OLDER] });
        expect(log.some((entry) => entry.call.startsWith("DELETE"))).toBe(false);
    });

    it("reports a validator refusal as failed, nothing deleted", async () => {
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`GET ${DOC}?rev=${WIN}`, { body: { _id: "page:home", _rev: WIN } }],
            [`PUT ${DOC}`, { status: 403, body: { error: "forbidden", reason: "title required" } }],
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
        ]);
        const result = await client(fetchMock).resolve("db", mergePlan);
        done();
        expect(result.status).toBe("failed");
        expect(result.message).toMatch(/HTTP 403: title required/);
    });

    it("keeps going after a failed delete and reports exactly what remains", async () => {
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`DELETE ${DOC}?rev=${OTHER}`, { status: 409, body: { error: "conflict", reason: "Document update conflict." } }],
            [`DELETE ${DOC}?rev=${OLDER}`, { body: { ok: true, rev: TOMB_OLDER } }],
            [`GET ${DOC}?conflicts=true`, current([OTHER])],
        ]);
        const result = await client(fetchMock).resolve("db", { ...mergePlan, write: null });
        done();
        expect(result.status).toBe("partial");
        expect(result.remaining).toEqual([OTHER]);
        expect(result.discarded[0]).toMatchObject({ rev: OTHER, ok: false, status: 409, reason: "Document update conflict." });
    });

    it("counts a leaf someone else already removed as done", async () => {
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER, OLDER])],
            [`DELETE ${DOC}?rev=${OTHER}`, { body: { ok: true, rev: TOMB_OTHER } }],
            [`DELETE ${DOC}?rev=${OLDER}`, { status: 404, body: { error: "not_found", reason: "missing" } }],
            [`GET ${DOC}?conflicts=true`, current([])],
        ]);
        const result = await client(fetchMock).resolve("db", { ...mergePlan, write: null });
        done();
        expect(result.status).toBe("resolved");
        expect(result.discarded[1]).toMatchObject({ ok: true, alreadyGone: true });
    });

    it("deletes the whole document in delete mode", async () => {
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true`, current([OTHER])],
            [`DELETE ${DOC}?rev=${OTHER}`, { body: { ok: true, rev: TOMB_OTHER } }],
            [`DELETE ${DOC}?rev=${WIN}`, { body: { ok: true, rev: R(4, "w") } }],
            [`GET ${DOC}?conflicts=true`, { status: 404, body: { error: "not_found", reason: "deleted" } }],
        ]);
        const result = await client(fetchMock).resolve("db", {
            docId: "page:home",
            mode: "delete",
            baseRev: WIN,
            expectedLeaves: [WIN, OTHER],
            write: null,
            discard: [OTHER, WIN],
        });
        done();
        expect(result).toMatchObject({ status: "resolved", winnerRev: null, remaining: [] });
    });

    it("encodes design doc paths with a readable slash", async () => {
        const { fetchMock, done } = scriptedFetch([[`GET /db/_design/app?conflicts=true`, { status: 404, body: { error: "not_found" } }]]);
        await client(fetchMock).resolve("db", { ...mergePlan, docId: "_design/app" });
        done();
    });

    it("turns an unreachable server into a readable error", async () => {
        const failing: FetchLike = async () => {
            throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
        };
        await expect(client(failing).resolve("db", mergePlan)).rejects.toBeInstanceOf(ConflictCouchError);
        await expect(client(failing).resolve("db", mergePlan)).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/refused/) });
    });

    it("turns a refused login into an auth error", async () => {
        const { fetchMock } = scriptedFetch([[`GET ${DOC}?conflicts=true`, { status: 401, body: { error: "unauthorized", reason: "Name or password is incorrect." } }]]);
        await expect(client(fetchMock).resolve("db", mergePlan)).rejects.toMatchObject({ status: 401, failure: { kind: "auth" } });
    });
});

describe("listConflicts", () => {
    it("finds multi-leaf docs in the changes feed and confirms them with _all_docs", async () => {
        const { fetchMock, log, done } = scriptedFetch([
            ["GET /db", { body: { doc_count: 3 } }],
            [
                "GET /db/_changes?style=all_docs&seq_interval=10000",
                {
                    body: {
                        results: [
                            { seq: "1", id: "a", changes: [{ rev: WIN }, { rev: OTHER }] },
                            { seq: "2", id: "b", changes: [{ rev: WIN }] },
                            { seq: "3", id: "c", changes: [{ rev: WIN }, { rev: OLDER }] },
                            { seq: "4", id: "gone", deleted: true, changes: [{ rev: WIN }, { rev: OTHER }] },
                        ],
                    },
                },
            ],
            [
                "POST /db/_all_docs?include_docs=true&conflicts=true",
                {
                    body: {
                        rows: [
                            { id: "a", doc: { _id: "a", _rev: WIN, _conflicts: [OTHER] } },
                            // c's other leaf is deleted: not a conflict
                            { id: "c", doc: { _id: "c", _rev: WIN } },
                        ],
                    },
                },
            ],
        ]);
        const result = await client(fetchMock).listConflicts("db");
        done();
        expect(log[2]!.body).toEqual({ keys: ["a", "c"] });
        expect(result).toMatchObject({ exists: true, total: 1, candidates: 2, truncated: false, partial: null });
        expect(result.items).toEqual([{ id: "a", winnerRev: WIN, conflictRevs: [OTHER], isDesign: false }]);
    });

    it("reports a missing database", async () => {
        const { fetchMock, done } = scriptedFetch([["GET /db", { status: 404, body: { error: "not_found" } }]]);
        expect(await client(fetchMock).listConflicts("db")).toMatchObject({ exists: false, total: 0 });
        done();
    });
});

describe("readConflictDoc", () => {
    it("reads the winner and every other leaf with one open_revs request", async () => {
        const deleted = R(4, "d");
        const openRevs = encodeURIComponent(JSON.stringify([OTHER, deleted]));
        const { fetchMock, done } = scriptedFetch([
            [`GET ${DOC}?conflicts=true&deleted_conflicts=true&revs=true`, { body: { _id: "page:home", _rev: WIN, _conflicts: [OTHER], _deleted_conflicts: [deleted] } }],
            [`GET ${DOC}?open_revs=${openRevs}&revs=true&latest=false`, { body: [{ ok: { _id: "page:home", _rev: OTHER, t: 1 } }, { missing: deleted }] }],
        ]);
        const result = await client(fetchMock).readConflictDoc("db", "page:home");
        done();
        expect(result!.leaves).toEqual({ [OTHER]: { _id: "page:home", _rev: OTHER, t: 1 }, [deleted]: null });
    });

    it("returns null for a missing doc", async () => {
        const { fetchMock } = scriptedFetch([[`GET ${DOC}?conflicts=true&deleted_conflicts=true&revs=true`, { status: 404, body: { error: "not_found" } }]]);
        expect(await client(fetchMock).readConflictDoc("db", "page:home")).toBeNull();
    });
});

describe("bulkKeepWinner", () => {
    it("skips docs whose winner changed, deletes in rounds and verifies", async () => {
        const { fetchMock, log, done } = scriptedFetch([
            [
                "POST /db/_all_docs?include_docs=true&conflicts=true",
                {
                    body: {
                        rows: [
                            { key: "a", doc: { _id: "a", _rev: WIN, _conflicts: [OTHER, OLDER] } },
                            { key: "b", doc: { _id: "b", _rev: R(5, "x"), _conflicts: [OTHER] } },
                            { key: "c", doc: { _id: "c", _rev: WIN, _conflicts: [OTHER] } },
                        ],
                    },
                },
            ],
            [
                "POST /db/_bulk_docs",
                {
                    status: 201,
                    body: [
                        { ok: true, id: "a", rev: TOMB_OTHER },
                        { id: "c", error: "conflict", reason: "Document update conflict." },
                    ],
                },
            ],
            ["POST /db/_bulk_docs", { status: 201, body: [{ ok: true, id: "a", rev: TOMB_OLDER }] }],
            [
                "POST /db/_all_docs?include_docs=true&conflicts=true",
                {
                    body: {
                        rows: [
                            { key: "a", doc: { _id: "a", _rev: WIN } },
                            { key: "c", doc: { _id: "c", _rev: WIN, _conflicts: [OTHER] } },
                        ],
                    },
                },
            ],
        ]);
        const results = await client(fetchMock).bulkKeepWinner("db", [
            { id: "a", winnerRev: WIN, discardRevs: [OTHER, OLDER] },
            { id: "b", winnerRev: WIN, discardRevs: [OTHER] },
            { id: "c", winnerRev: WIN, discardRevs: [OTHER] },
        ]);
        done();
        expect(log[1]!.body).toEqual({
            docs: [
                { _id: "a", _rev: OTHER, _deleted: true },
                { _id: "c", _rev: OTHER, _deleted: true },
            ],
        });
        expect(log[3]!.body).toEqual({ keys: ["a", "c"] });
        expect(results.map((result) => [result.id, result.status])).toEqual([
            ["a", "resolved"],
            ["b", "stale"],
            ["c", "failed"],
        ]);
        expect(results[2]!.remaining).toEqual([OTHER]);
    });

    it("counts revisions already gone as done without sending them", async () => {
        const { fetchMock, done } = scriptedFetch([
            ["POST /db/_all_docs?include_docs=true&conflicts=true", { body: { rows: [{ key: "a", doc: { _id: "a", _rev: WIN } }] } }],
            ["POST /db/_all_docs?include_docs=true&conflicts=true", { body: { rows: [{ key: "a", doc: { _id: "a", _rev: WIN } }] } }],
        ]);
        const [result] = await client(fetchMock).bulkKeepWinner("db", [{ id: "a", winnerRev: WIN, discardRevs: [OTHER] }]);
        done();
        expect(result).toMatchObject({ status: "resolved", discarded: [{ rev: OTHER, ok: true, alreadyGone: true }] });
    });

    it("marks every entry of a refused _bulk_docs request as failed", async () => {
        const { fetchMock } = scriptedFetch([
            ["POST /db/_all_docs?include_docs=true&conflicts=true", { body: { rows: [{ key: "a", doc: { _id: "a", _rev: WIN, _conflicts: [OTHER] } }] } }],
            ["POST /db/_bulk_docs", { status: 500, body: { error: "unknown", reason: "boom" } }],
            ["POST /db/_all_docs?include_docs=true&conflicts=true", { body: { rows: [{ key: "a", doc: { _id: "a", _rev: WIN, _conflicts: [OTHER] } }] } }],
        ]);
        const [result] = await client(fetchMock).bulkKeepWinner("db", [{ id: "a", winnerRev: WIN, discardRevs: [OTHER] }]);
        expect(result).toMatchObject({ status: "failed", remaining: [OTHER] });
        expect(result!.message).toMatch(/boom/);
    });
});

describe("fetchRevisions", () => {
    it("reads revisions with _bulk_get and marks unreadable ones", async () => {
        const { fetchMock, log } = scriptedFetch([
            [
                "POST /db/_bulk_get?revs=true",
                {
                    body: {
                        results: [
                            { id: "a", docs: [{ ok: { _id: "a", _rev: OTHER, t: 1 } }] },
                            { id: "a", docs: [{ error: { id: "a", rev: OLDER, error: "not_found" } }] },
                        ],
                    },
                },
            ],
        ]);
        const result = await client(fetchMock).fetchRevisions("db", [{ id: "a", revs: [OTHER, OLDER] }]);
        expect(log[0]!.body).toEqual({ docs: [{ id: "a", rev: OTHER }, { id: "a", rev: OLDER }] });
        expect(result).toEqual([
            { id: "a", rev: OTHER, doc: { _id: "a", _rev: OTHER, t: 1 } },
            { id: "a", rev: OLDER, doc: null },
        ]);
    });
});

describe("restoreBranches (undo)", () => {
    it("writes the old body, with inline attachments, on top of the tombstone", async () => {
        const { fetchMock, log, done } = scriptedFetch([
            [
                `GET ${DOC}?rev=${OTHER}&attachments=true`,
                { body: { _id: "page:home", _rev: OTHER, t: 1, _revisions: {}, _attachments: { "a.txt": { content_type: "text/plain", data: "aGk=", digest: "md5-x", revpos: 2 } } } },
            ],
            [`PUT ${DOC}`, { status: 201, body: { ok: true, rev: R(5, "r") } }],
            [`GET ${DOC}?conflicts=true`, current([R(5, "r")])],
        ]);
        const result = await client(fetchMock).restoreBranches("db", "page:home", [{ originalRev: OTHER, tombstoneRev: TOMB_OTHER }]);
        done();
        expect(log[1]!.body).toEqual({ t: 1, _id: "page:home", _rev: TOMB_OTHER, _attachments: { "a.txt": { content_type: "text/plain", data: "aGk=" } } });
        expect(result).toEqual({ results: [{ originalRev: OTHER, ok: true, rev: R(5, "r"), usedBackup: false }], winnerRev: WIN, conflicts: [R(5, "r")] });
    });

    it("falls back to the backup body after compaction", async () => {
        const { fetchMock, log } = scriptedFetch([
            [`GET ${DOC}?rev=${OTHER}&attachments=true`, { status: 404, body: { error: "not_found", reason: "missing" } }],
            [`PUT ${DOC}`, { status: 201, body: { ok: true, rev: R(5, "r") } }],
            [`GET ${DOC}?conflicts=true`, current([R(5, "r")])],
        ]);
        const result = await client(fetchMock).restoreBranches("db", "page:home", [{ originalRev: OTHER, tombstoneRev: TOMB_OTHER, fallbackBody: { t: 2 } }]);
        expect(log[1]!.body).toEqual({ t: 2, _id: "page:home", _rev: TOMB_OTHER });
        expect(result.results[0]).toMatchObject({ ok: true, usedBackup: true });
    });

    it("fails a branch with neither the old revision nor a backup", async () => {
        const { fetchMock } = scriptedFetch([
            [`GET ${DOC}?rev=${OTHER}&attachments=true`, { status: 404, body: { error: "not_found" } }],
            [`GET ${DOC}?conflicts=true`, current([])],
        ]);
        const result = await client(fetchMock).restoreBranches("db", "page:home", [{ originalRev: OTHER, tombstoneRev: TOMB_OTHER }]);
        expect(result.results[0]).toMatchObject({ ok: false });
    });
});

describe("remote side (safe transport)", () => {
    beforeEach(() => {
        vi.mocked(remoteFetch).mockReset();
    });

    const remoteClient = () =>
        createConflictCouch({
            side: "remote",
            baseUrl: "https://db.example.com",
            auth: "Basic eA==",
            allowedHosts: "db.example.com",
        });

    it("uses the safe transport with the allowlist and never echoes remote error bodies", async () => {
        vi.mocked(remoteFetch).mockResolvedValue(
            new Response(JSON.stringify({ error: "unauthorized", reason: "secret upstream detail" }), { status: 401 }),
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        const error = await remoteClient().resolve("db", mergePlan).catch((caught: unknown) => caught);
        expect(error).toMatchObject({
            status: 401,
            failure: {
                side: "remote",
                kind: "auth",
                message: "The remote server refused the username or password.",
            },
        });
        expect(JSON.stringify(error)).not.toContain("secret upstream detail");
        expect(vi.mocked(remoteFetch).mock.calls[0]![0]).toBe("https://db.example.com/db/page%3Ahome?conflicts=true");
        expect(vi.mocked(remoteFetch).mock.calls[0]![1]).toMatchObject({
            allowedHosts: "db.example.com",
            method: "GET",
        });
    });

    it("maps a blocked remote destination to a blocked failure and generic message", async () => {
        vi.mocked(remoteFetch).mockRejectedValue(
            new RemoteFetchError("blocked-address", "https://db.example.com secret detail"),
        );
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const error = await remoteClient().resolve("db", mergePlan).catch((caught: unknown) => caught);
        expect(error).toMatchObject({
            status: 0,
            failure: {
                side: "remote",
                kind: "blocked",
                message: "The remote address is not permitted.",
            },
        });
        expect(JSON.stringify(error)).not.toContain("secret detail");
        expect(log).toHaveBeenCalled();
        expect(JSON.stringify(log.mock.calls[0])).not.toContain("secret detail");
        log.mockRestore();
    });
});
