import { describe, expect, it } from "vitest";
import {
    backupFileName,
    backupFromSnapshot,
    buildBulkDeleteRounds,
    buildConflictSnapshot,
    buildResolutionPlan,
    buildWriteDocument,
    checkMergedJson,
    deleteAtPath,
    docPathSegment,
    findDroppedValues,
    getAtPath,
    isValidDbName,
    isValidDocId,
    isValidRev,
    liveLeafRevs,
    locateJsonError,
    parseConflictListRows,
    readBulkEntry,
    readResolutionPlan,
    readRestoreBranches,
    restorableBranches,
    retryableRevs,
    revisionsMatchingResult,
    sameLeafSet,
    setAtPath,
    sortRevsNewestFirst,
    stripCouchMeta,
    summarizeBulk,
    summarizeResolution,
    takeFromRevision,
    type ConflictDocSnapshot,
    type ResolutionPlan,
} from "#database/utils/conflict-resolution";

const R = (generation: number, letter: string) => `${generation}-${letter.repeat(32)}`;
const WIN = R(3, "c");
const OTHER = R(3, "a");
const OLDER = R(2, "f");
const DELETED = R(4, "d");

const snapshotFixture = (overrides: { winnerAttachments?: Record<string, unknown>; otherAttachments?: Record<string, unknown>; missingOther?: boolean; id?: string } = {}): ConflictDocSnapshot =>
    buildConflictSnapshot({
        dbName: "rs--content",
        side: "local",
        fetchedAt: "2026-11-17T08:00:00.000Z",
        current: {
            _id: overrides.id ?? "page:home",
            _rev: WIN,
            title: "Home",
            body: { blocks: [1, 2], lang: "en" },
            ...(overrides.winnerAttachments ? { _attachments: overrides.winnerAttachments } : {}),
            _conflicts: [OLDER, OTHER],
            _deleted_conflicts: [DELETED],
            _revisions: { start: 3, ids: ["c".repeat(32), "b".repeat(32), "z".repeat(32)] },
        },
        leaves: {
            [OTHER]: overrides.missingOther
                ? null
                : {
                      _id: "page:home",
                      _rev: OTHER,
                      title: "Home page",
                      body: { blocks: [1, 2, 3], lang: "en" },
                      seo: { description: "Welcome" },
                      ...(overrides.otherAttachments ? { _attachments: overrides.otherAttachments } : {}),
                      _revisions: { start: 3, ids: ["a".repeat(32), "b".repeat(32), "z".repeat(32)] },
                  },
            [OLDER]: { _id: "page:home", _rev: OLDER, title: "Old", body: { blocks: [], lang: "ro" } },
            [DELETED]: { _id: "page:home", _rev: DELETED, _deleted: true },
        },
    });

describe("input validation", () => {
    it("accepts CouchDB database names and the system databases", () => {
        expect(isValidDbName("rs--content")).toBe(true);
        expect(isValidDbName("a/b_c$(d)+e-f")).toBe(true);
        expect(isValidDbName("_users")).toBe(true);
        expect(isValidDbName("Upper")).toBe(false);
        expect(isValidDbName("_secret")).toBe(false);
        expect(isValidDbName("1abc")).toBe(false);
        expect(isValidDbName("")).toBe(false);
        expect(isValidDbName(42)).toBe(false);
    });

    it("accepts doc ids that can hold conflicts", () => {
        expect(isValidDocId("page:home")).toBe(true);
        expect(isValidDocId("_design/app")).toBe(true);
        expect(isValidDocId("_design/")).toBe(false);
        expect(isValidDocId("_local/x")).toBe(false);
        expect(isValidDocId("_all_docs")).toBe(false);
        expect(isValidDocId("")).toBe(false);
    });

    it("accepts revision ids only", () => {
        expect(isValidRev(WIN)).toBe(true);
        expect(isValidRev("0-abc")).toBe(false);
        expect(isValidRev("3-")).toBe(false);
        expect(isValidRev("3-abc?x")).toBe(false);
    });

    it("keeps the _design/ slash in doc paths", () => {
        expect(docPathSegment("_design/my app")).toBe("_design/my%20app");
        expect(docPathSegment("a/b")).toBe("a%2Fb");
    });
});

describe("listing", () => {
    it("keeps only docs with live conflicts, newest conflict first", () => {
        const items = parseConflictListRows({
            rows: [
                { id: "b", doc: { _id: "b", _rev: WIN, _conflicts: [OLDER, OTHER] } },
                { id: "a", doc: { _id: "a", _rev: WIN } },
                { id: "_design/x", doc: { _id: "_design/x", _rev: WIN, _conflicts: [OTHER] } },
                { key: "gone", error: "not_found" },
                { id: "c", value: { deleted: true }, doc: null },
            ],
        });
        expect(items).toEqual([
            { id: "_design/x", winnerRev: WIN, conflictRevs: [OTHER], isDesign: true },
            { id: "b", winnerRev: WIN, conflictRevs: [OTHER, OLDER], isDesign: false },
        ]);
        expect(parseConflictListRows(null)).toEqual([]);
    });

    it("sorts revisions by generation then hash, descending", () => {
        expect(sortRevsNewestFirst([OLDER, OTHER, WIN])).toEqual([WIN, OTHER, OLDER]);
    });
});

describe("buildConflictSnapshot", () => {
    it("splits winner, live conflicts and deleted leaves", () => {
        const snapshot = snapshotFixture();
        expect(snapshot.id).toBe("page:home");
        expect(snapshot.winner).toMatchObject({ rev: WIN, role: "winner", generation: 3, missing: false, body: { title: "Home", body: { blocks: [1, 2], lang: "en" } } });
        expect(snapshot.winner.body).not.toHaveProperty("_conflicts");
        expect(snapshot.conflicts.map((revision) => revision.rev)).toEqual([OTHER, OLDER]);
        expect(snapshot.deletedLeaves).toHaveLength(1);
        expect(snapshot.deletedLeaves[0]).toMatchObject({ rev: DELETED, deleted: true, role: "deleted" });
        expect(snapshot.winner.ancestry[1]).toBe(`2-${"b".repeat(32)}`);
        expect(liveLeafRevs(snapshot)).toEqual([WIN, OTHER, OLDER]);
    });

    it("marks unreadable leaves as missing", () => {
        const snapshot = snapshotFixture({ missingOther: true });
        expect(snapshot.conflicts[0]).toMatchObject({ rev: OTHER, missing: true, raw: null, body: {} });
    });

    it("strips CouchDB meta fields only", () => {
        expect(stripCouchMeta({ _id: "x", _rev: "1-a", _attachments: {}, title: "t", __proto: 1 })).toEqual({ title: "t", __proto: 1 });
    });
});

describe("path editing", () => {
    const doc = { a: { b: [1, { c: 2 }] }, d: 1 };

    it("reads paths", () => {
        expect(getAtPath(doc, ["a", "b", 1, "c"])).toEqual({ present: true, value: 2 });
        expect(getAtPath(doc, ["a", "x"])).toEqual({ present: false });
        expect(getAtPath(doc, ["a", "b", 9])).toEqual({ present: false });
    });

    it("sets and deletes without mutating", () => {
        const set = setAtPath(doc, ["a", "e", "f"], { g: 1 });
        expect(set).toEqual({ a: { b: [1, { c: 2 }], e: { f: { g: 1 } } }, d: 1 });
        expect(doc).toEqual({ a: { b: [1, { c: 2 }] }, d: 1 });
        expect(deleteAtPath(doc, ["a", "b"])).toEqual({ a: {}, d: 1 });
        expect(deleteAtPath(doc, ["missing"])).toBe(doc);
    });

    it("takes a field from a revision, removing it when the revision lacks it", () => {
        const result = { title: "Home", seo: { description: "x" } };
        expect(takeFromRevision(result, ["title"], { title: "Other" })).toEqual({ title: "Other", seo: { description: "x" } });
        expect(takeFromRevision(result, ["seo"], { title: "Home" })).toEqual({ title: "Home" });
    });

    it("tells which revisions match the result at a path", () => {
        const bodies = [{ t: 1 }, { t: 2 }, { t: 1 }, {}];
        expect(revisionsMatchingResult({ t: 1 }, ["t"], bodies)).toEqual([0, 2]);
        expect(revisionsMatchingResult({}, ["t"], bodies)).toEqual([3]);
    });
});

describe("checkMergedJson", () => {
    it("accepts an object and drops managed fields with a warning", () => {
        const check = checkMergedJson('{"_id":"page:home","_rev":"3-x","title":"T","_attachments":{}}', "page:home");
        expect(check.ok).toBe(true);
        expect(check.value).toEqual({ title: "T" });
        expect(check.warnings).toHaveLength(2);
    });

    it("rejects syntax errors with a position", () => {
        const check = checkMergedJson('{\n  "a": 1,\n}', "x");
        expect(check.ok).toBe(false);
        expect(check.error).toMatch(/Invalid JSON/);
        expect(check.line).toBeGreaterThanOrEqual(2);
    });

    it("rejects arrays, other ids, _deleted and unknown _ fields", () => {
        expect(checkMergedJson("[1]", "x").error).toMatch(/object/);
        expect(checkMergedJson('{"_id":"y"}', "x").error).toMatch(/_id/);
        expect(checkMergedJson('{"_deleted":true}', "x").error).toMatch(/Delete the document/);
        expect(checkMergedJson('{"_secret":1}', "x").error).toMatch(/_secret/);
        expect(checkMergedJson("  ", "x").ok).toBe(false);
    });

    it("locates errors from the different engine messages", () => {
        expect(locateJsonError("ab\ncd", "Unexpected token at position 4")).toEqual({ line: 2, column: 2 });
        expect(locateJsonError("", "Expected x (line 3 column 7)")).toEqual({ line: 3, column: 7 });
        expect(locateJsonError("{", "Unexpected end of JSON input")).toEqual({ line: 1, column: 2 });
    });
});

describe("findDroppedValues", () => {
    it("lists fields whose discarded value is not in the result", () => {
        const dropped = findDroppedValues({ title: "Home", meta: { a: 1 } }, [
            { rev: OTHER, body: { title: "Home page", meta: { a: 1, b: 2 }, seo: { description: "x", keywords: ["y"] } } },
            { rev: OLDER, body: { title: "Home" } },
        ]);
        expect(dropped.map((entry) => [entry.label, entry.revs])).toEqual([
            ["title", [OTHER]],
            ["meta.b", [OTHER]],
            ["seo", [OTHER]],
        ]);
    });

    it("does not count a field the result keeps or that a discarded revision lacks", () => {
        expect(findDroppedValues({ a: 1, b: 2 }, [{ rev: OTHER, body: { a: 1 } }])).toEqual([]);
        expect(findDroppedValues({ a: 1 }, [])).toEqual([]);
    });
});

describe("buildResolutionPlan", () => {
    it("keeps the winner unchanged: no write, discard the other leaves", () => {
        const snapshot = snapshotFixture();
        const build = buildResolutionPlan({ snapshot, mode: "merge", baseRev: WIN, merged: snapshot.winner.body });
        expect(build.ok).toBe(true);
        expect(build.plan).toEqual({
            docId: "page:home",
            mode: "merge",
            baseRev: WIN,
            expectedLeaves: [WIN, OTHER, OLDER],
            write: null,
            discard: [OTHER, OLDER],
        });
        expect(build.droppedValues.map((entry) => entry.label)).toEqual(["title", "body.blocks", "body.lang", "seo"]);
        expect(build.warnings.map((warning) => warning.code)).toContain("dropped-values");
    });

    it("writes a merged body on the winner", () => {
        const snapshot = snapshotFixture();
        const merged = { ...snapshot.winner.body, seo: { description: "Welcome" } };
        const build = buildResolutionPlan({ snapshot, mode: "merge", baseRev: WIN, merged });
        expect(build.plan!.write).toEqual({ body: merged });
        expect(build.plan!.discard).toEqual([OTHER, OLDER]);
    });

    it("keeps another leaf: the winner is discarded last", () => {
        const snapshot = snapshotFixture();
        const build = buildResolutionPlan({ snapshot, mode: "merge", baseRev: OTHER, merged: snapshot.conflicts[0]!.body });
        expect(build.plan!.write).toBeNull();
        expect(build.plan!.discard).toEqual([OLDER, WIN]);
        expect(build.warnings.map((warning) => warning.code)).toContain("base-not-winner");
    });

    it("deletes the document: every live leaf is discarded, winner last", () => {
        const snapshot = snapshotFixture();
        const build = buildResolutionPlan({ snapshot, mode: "delete", baseRev: WIN, merged: null });
        expect(build.plan!.discard).toEqual([OTHER, OLDER, WIN]);
        expect(build.plan!.write).toBeNull();
        expect(build.warnings[0]).toMatchObject({ code: "delete-document", level: "danger" });
    });

    it("warns about differing attachments, design docs and remote writes", () => {
        const snapshot = snapshotFixture({
            id: "_design/app",
            winnerAttachments: { "a.png": { digest: "md5-A", length: 1, stub: true } },
            otherAttachments: { "a.png": { digest: "md5-B", length: 1, stub: true } },
        });
        const build = buildResolutionPlan({ snapshot, mode: "merge", baseRev: WIN, merged: snapshot.winner.body, side: "remote" });
        expect(build.warnings.map((warning) => warning.code)).toEqual(expect.arrayContaining(["attachments-differ", "design-doc", "remote-write"]));
    });

    it("refuses bad input", () => {
        const snapshot = snapshotFixture();
        expect(buildResolutionPlan({ snapshot, mode: "merge", baseRev: DELETED, merged: {} }).ok).toBe(false);
        expect(buildResolutionPlan({ snapshot, mode: "merge", baseRev: WIN, merged: null }).ok).toBe(false);
        const missing = snapshotFixture({ missingOther: true });
        expect(buildResolutionPlan({ snapshot: missing, mode: "merge", baseRev: OTHER, merged: {} }).ok).toBe(false);
        expect(buildResolutionPlan({ snapshot: missing, mode: "merge", baseRev: WIN, merged: missing.winner.body }).warnings.map((w) => w.code)).toContain("base-missing");
        const single = { ...snapshot, conflicts: [] };
        expect(buildResolutionPlan({ snapshot: single, mode: "merge", baseRev: WIN, merged: {} }).error).toMatch(/no conflicts/);
    });
});

describe("buildWriteDocument", () => {
    it("puts the body on the base revision and keeps attachments as stubs", () => {
        const doc = buildWriteDocument("page:home", WIN, { title: "T", _rev: "9-x" }, {
            "a.png": { content_type: "image/png", digest: "md5-A", length: 3, revpos: 2, stub: true },
        });
        expect(doc).toEqual({
            title: "T",
            _id: "page:home",
            _rev: WIN,
            _attachments: { "a.png": { content_type: "image/png", digest: "md5-A", length: 3, revpos: 2, stub: true } },
        });
        expect(buildWriteDocument("x", WIN, { a: 1 }, {})).toEqual({ a: 1, _id: "x", _rev: WIN });
    });
});

describe("readResolutionPlan (server-side re-check)", () => {
    const valid = { mode: "merge", baseRev: WIN, expectedLeaves: [WIN, OTHER], discard: [OTHER], write: { body: { a: 1 } } };

    it("accepts a consistent plan", () => {
        expect(readResolutionPlan(valid, "doc")).toEqual({ docId: "doc", ...valid });
        expect(readResolutionPlan({ ...valid, write: null }, "doc")!.write).toBeNull();
    });

    it("refuses inconsistent or unsafe plans", () => {
        expect(readResolutionPlan({ ...valid, discard: [WIN] }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, discard: [R(9, "e")] }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, expectedLeaves: [WIN] }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, baseRev: R(9, "e") }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, write: { body: { _deleted: true } } }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, mode: "delete" }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, mode: "nuke" }, "doc")).toBeNull();
        expect(readResolutionPlan({ ...valid, discard: ["../x"] }, "doc")).toBeNull();
        expect(readResolutionPlan(null, "doc")).toBeNull();
    });

    it("accepts delete plans that discard the base", () => {
        expect(readResolutionPlan({ mode: "delete", baseRev: WIN, expectedLeaves: [WIN, OTHER], discard: [OTHER, WIN], write: null }, "doc")).not.toBeNull();
    });

    it("compares leaf sets in any order", () => {
        expect(sameLeafSet([WIN, OTHER], [OTHER, WIN])).toBe(true);
        expect(sameLeafSet([WIN], [WIN, OTHER])).toBe(false);
    });
});

describe("summarizeResolution", () => {
    const plan: ResolutionPlan = { docId: "d", mode: "merge", baseRev: WIN, expectedLeaves: [WIN, OTHER, OLDER], write: { body: {} }, discard: [OTHER, OLDER] };

    it("is resolved when every discard worked and no conflicts remain", () => {
        const result = summarizeResolution({
            plan,
            wroteRev: R(4, "n"),
            discarded: [
                { rev: OTHER, ok: true, tombstoneRev: R(4, "t") },
                { rev: OLDER, ok: true, alreadyGone: true },
            ],
            after: { exists: true, winnerRev: R(4, "n"), conflicts: [] },
        });
        expect(result).toMatchObject({ status: "resolved", winnerRev: R(4, "n"), remaining: [] });
        expect(result.message).toMatch(/merged result written, 2 revisions discarded/);
    });

    it("is partial and lists what remains when a discard fails", () => {
        const result = summarizeResolution({
            plan,
            wroteRev: R(4, "n"),
            discarded: [
                { rev: OTHER, ok: true, tombstoneRev: R(4, "t") },
                { rev: OLDER, ok: false, status: 409, reason: "Document update conflict." },
            ],
            after: { exists: true, winnerRev: R(4, "n"), conflicts: [OLDER] },
        });
        expect(result.status).toBe("partial");
        expect(result.remaining).toEqual([OLDER]);
        expect(result.message).toMatch(/1 of 2 revisions could not be discarded/);
        expect(retryableRevs(result)).toEqual([OLDER]);
    });

    it("reports conflicts that appeared meanwhile", () => {
        const result = summarizeResolution({
            plan,
            wroteRev: null,
            discarded: [
                { rev: OTHER, ok: true },
                { rev: OLDER, ok: true },
            ],
            after: { exists: true, winnerRev: WIN, conflicts: [R(5, "q")] },
        });
        expect(result.status).toBe("partial");
        expect(result.message).toMatch(/1 new conflicting revision appeared/);
        expect(retryableRevs(result)).toEqual([]);
    });

    it("falls back to the failed revisions when the final read failed", () => {
        const result = summarizeResolution({ plan, wroteRev: null, discarded: [{ rev: OTHER, ok: false, status: 500 }, { rev: OLDER, ok: true }], after: null });
        expect(result.remaining).toEqual([OTHER]);
        expect(result.winnerRev).toBeNull();
    });

    it("words a deletion", () => {
        const result = summarizeResolution({
            plan: { ...plan, mode: "delete", write: null, discard: [OTHER, OLDER, WIN] },
            wroteRev: null,
            discarded: [OTHER, OLDER, WIN].map((rev) => ({ rev, ok: true })),
            after: { exists: false, winnerRev: null, conflicts: [] },
        });
        expect(result).toMatchObject({ status: "resolved", winnerRev: null });
        expect(result.message).toMatch(/^Deleted/);
    });
});

describe("bulk helpers", () => {
    it("puts at most one edit per doc in each _bulk_docs round", () => {
        const rounds = buildBulkDeleteRounds([
            { id: "a", discardRevs: [OTHER, OLDER] },
            { id: "b", discardRevs: [OTHER] },
        ]);
        expect(rounds).toEqual([
            [
                { _id: "a", _rev: OTHER, _deleted: true },
                { _id: "b", _rev: OTHER, _deleted: true },
            ],
            [{ _id: "a", _rev: OLDER, _deleted: true }],
        ]);
    });

    it("reads _bulk_docs entries", () => {
        expect(readBulkEntry(OTHER, { ok: true, id: "a", rev: R(4, "t") })).toEqual({ rev: OTHER, ok: true, tombstoneRev: R(4, "t") });
        expect(readBulkEntry(OTHER, { id: "a", error: "conflict", reason: "Document update conflict." })).toMatchObject({ ok: false, status: 409 });
        expect(readBulkEntry(OTHER, { id: "a", error: "not_found" })).toMatchObject({ ok: true, alreadyGone: true });
        expect(readBulkEntry(OTHER, null)).toMatchObject({ ok: false });
    });

    it("totals a bulk run", () => {
        expect(
            summarizeBulk([
                { id: "a", status: "resolved", discarded: [{ rev: OTHER, ok: true }, { rev: OLDER, ok: true, alreadyGone: true }], remaining: [], message: "" },
                { id: "b", status: "stale", discarded: [], remaining: [], message: "" },
            ]),
        ).toEqual({ resolved: 1, partial: 0, stale: 1, failed: 0, discarded: 1 });
    });
});

describe("backups and undo", () => {
    it("backs up every live leaf of a snapshot", () => {
        const backup = backupFromSnapshot(snapshotFixture({ missingOther: true }), "this server");
        expect(backup.kind).toBe("couchdb-conflict-backup");
        expect(backup.docs[0]!.revisions.map((doc) => doc._rev)).toEqual([WIN, OLDER]);
        expect(backup.docs[0]!.unreadable).toEqual([OTHER]);
    });

    it("names backup files safely", () => {
        expect(backupFileName("rs--content", "remote", new Date("2026-11-17T08:30:00.123Z"), "a/b c")).toBe(
            "conflicts-rs--content-remote-a_b_c-2026-11-17T08-30-00Z.json",
        );
    });

    it("offers to restore discarded branches that have a tombstone", () => {
        const snapshot = snapshotFixture();
        const branches = restorableBranches(
            {
                status: "resolved",
                docId: "page:home",
                wroteRev: null,
                remaining: [],
                winnerRev: WIN,
                message: "",
                discarded: [
                    { rev: OTHER, ok: true, tombstoneRev: R(4, "t") },
                    { rev: OLDER, ok: true, alreadyGone: true },
                ],
            },
            snapshot,
        );
        expect(branches).toEqual([{ originalRev: OTHER, tombstoneRev: R(4, "t"), fallbackBody: snapshot.conflicts[0]!.body }]);
    });

    it("validates restore requests", () => {
        expect(readRestoreBranches([{ originalRev: OTHER, tombstoneRev: R(4, "t"), fallbackBody: { _rev: "x", a: 1 } }])).toEqual([
            { originalRev: OTHER, tombstoneRev: R(4, "t"), fallbackBody: { a: 1 } },
        ]);
        expect(readRestoreBranches([])).toBeNull();
        expect(readRestoreBranches([{ originalRev: "bad", tombstoneRev: R(4, "t") }])).toBeNull();
    });
});
