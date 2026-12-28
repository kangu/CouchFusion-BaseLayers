import { describe, expect, it } from "vitest";
import {
    buildPreviewReport,
    buildRevsDiffBody,
    capList,
    chunkIds,
    classifyDocs,
    collectAffectedDesignDocs,
    compareRevWinner,
    describeFetchFailure,
    describeHttpFailure,
    findRevsDiffCandidates,
    parseChangesFeed,
    parseConflictedDocs,
    parseRevsDiff,
    parseValidators,
    pickConflictCandidates,
    revGeneration,
    type PreviewReportInput,
} from "#database/utils/replication-preview";

const feed = (rows: Array<[string, string[], boolean?]>) =>
    parseChangesFeed(
        rows.map(([id, revs, deleted]) => ({
            seq: "1",
            id,
            changes: revs.map((rev) => ({ rev })),
            ...(deleted ? { deleted: true } : {}),
        })),
    );

const baseInput = (overrides: Partial<PreviewReportInput> = {}): PreviewReportInput => ({
    dbName: "rs--content",
    direction: "down",
    remoteLabel: "couch.example.com",
    connectionFailure: null,
    sourceExists: true,
    targetExists: true,
    classification: {
        newDocs: [],
        updated: [],
        deleted: [],
        conflicts: [],
        identical: 10,
        targetAhead: [],
        targetOnly: 0,
        tombstones: 0,
    },
    existingTargetConflicts: 0,
    sourceConflicts: 0,
    designDocsAffected: [],
    targetValidators: [],
    jobs: {
        sameDirectionState: null,
        oppositeDirectionState: null,
        legacyDocExists: false,
    },
    ...overrides,
});

describe("revision helpers", () => {
    it("reads generations", () => {
        expect(revGeneration("12-abc")).toBe(12);
        expect(revGeneration("garbage")).toBe(0);
    });

    it("orders winners like CouchDB", () => {
        expect(compareRevWinner({ rev: "3-a", deleted: false }, { rev: "2-z", deleted: false })).toBeGreaterThan(0);
        expect(compareRevWinner({ rev: "2-b", deleted: false }, { rev: "2-a", deleted: false })).toBeGreaterThan(0);
        expect(compareRevWinner({ rev: "9-z", deleted: true }, { rev: "1-a", deleted: false })).toBeLessThan(0);
        expect(compareRevWinner({ rev: "2-a", deleted: false }, { rev: "2-a", deleted: false })).toBe(0);
    });
});

describe("parseChangesFeed", () => {
    it("keeps the winner first and the deleted flag", () => {
        const map = feed([
            ["a", ["2-x", "2-w"]],
            ["b", ["3-d"], true],
        ]);
        expect(map.get("a")).toEqual({ winner: "2-x", leaves: ["2-x", "2-w"], deleted: false });
        expect(map.get("b")?.deleted).toBe(true);
    });

    it("skips malformed rows", () => {
        const map = parseChangesFeed([null, { id: 1 }, { id: "x", changes: [] }, { id: "y", changes: [{}] }]);
        expect(map.size).toBe(0);
        expect(parseChangesFeed("nope").size).toBe(0);
    });
});

describe("revs diff helpers", () => {
    it("only diffs ids on both sides with different leaves", () => {
        const source = feed([
            ["same", ["1-a"]],
            ["diff", ["2-b"]],
            ["new", ["1-c"]],
        ]);
        const target = feed([
            ["same", ["1-a"]],
            ["diff", ["1-b"]],
            ["only", ["1-z"]],
        ]);
        expect(findRevsDiffCandidates(source, target)).toEqual(["diff"]);
        expect(buildRevsDiffBody(["diff", "missing"], source)).toEqual({ diff: ["2-b"] });
    });

    it("parses _revs_diff answers", () => {
        const map = parseRevsDiff({ a: { missing: ["2-x"], possible_ancestors: ["1-x"] }, b: { missing: [] } });
        expect(map.get("a")).toEqual(["2-x"]);
        expect(map.has("b")).toBe(false);
        expect(parseRevsDiff(null).size).toBe(0);
    });

    it("chunks lists", () => {
        expect(chunkIds([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
        expect(chunkIds([], 10)).toEqual([]);
    });
});

describe("classifyDocs", () => {
    const source = feed([
        ["identical", ["2-a"]],
        ["new", ["1-n"]],
        ["new-tombstone", ["2-t"], true],
        ["fast-forward", ["3-f"]],
        ["deleted-on-source", ["4-d"], true],
        ["diverged", ["3-s"]],
        ["diverged-target-wins", ["2-s"]],
        ["target-ahead", ["2-o"]],
        ["revived", ["3-r"]],
        ["source-tombstone-vs-live-edit", ["3-x"], true],
        ["_design/app", ["2-dd"]],
    ]);
    const target = feed([
        ["identical", ["2-a"]],
        ["fast-forward", ["2-f"]],
        ["deleted-on-source", ["3-d"]],
        ["diverged", ["3-t"]],
        ["diverged-target-wins", ["5-t"]],
        ["target-ahead", ["4-o"]],
        ["revived", ["3-q"], true],
        ["source-tombstone-vs-live-edit", ["3-y"]],
        ["_design/app", ["1-dd"]],
        ["target-only", ["1-z"]],
        ["target-only-deleted", ["2-z"], true],
    ]);
    // What _revs_diff would answer: source revisions the target lacks…
    const targetMissing = new Map<string, string[]>([
        ["fast-forward", ["3-f"]],
        ["deleted-on-source", ["4-d"]],
        ["diverged", ["3-s"]],
        ["diverged-target-wins", ["2-s"]],
        ["revived", ["3-r"]],
        ["source-tombstone-vs-live-edit", ["3-x"]],
        ["_design/app", ["2-dd"]],
    ]);
    // …and target revisions the source lacks (target-ahead: source lacks 4-o but target knows 2-o).
    const sourceMissing = new Map<string, string[]>([
        ["diverged", ["3-t"]],
        ["diverged-target-wins", ["5-t"]],
        ["target-ahead", ["4-o"]],
        ["revived", ["3-q"]],
        ["source-tombstone-vs-live-edit", ["3-y"]],
    ]);

    const result = classifyDocs({ source, target, targetMissing, sourceMissing });

    it("sorts docs into buckets", () => {
        expect(result.newDocs).toEqual(["new"]);
        expect(result.updated.sort()).toEqual(["_design/app", "fast-forward", "revived"]);
        expect(result.deleted).toEqual(["deleted-on-source"]);
        expect(result.identical).toBe(1);
        expect(result.targetAhead.sort()).toEqual(["source-tombstone-vs-live-edit", "target-ahead"]);
        expect(result.targetOnly).toBe(1);
        expect(result.tombstones).toBe(1);
    });

    it("predicts the conflict winner", () => {
        expect(result.conflicts).toEqual([
            { id: "diverged", sourceRev: "3-s", targetRev: "3-t", winner: "target" },
            { id: "diverged-target-wins", sourceRev: "2-s", targetRev: "5-t", winner: "target" },
        ]);
        const flipped = classifyDocs({
            source: feed([["d", ["4-a"]]]),
            target: feed([["d", ["3-b"]]]),
            targetMissing: new Map([["d", ["4-a"]]]),
            sourceMissing: new Map([["d", ["3-b"]]]),
        });
        expect(flipped.conflicts[0]?.winner).toBe("source");
    });

    it("lists affected design docs", () => {
        expect(collectAffectedDesignDocs(result)).toEqual(["_design/app"]);
    });
});

describe("conflict and validator parsing", () => {
    it("picks multi-leaf live docs", () => {
        const map = feed([
            ["a", ["2-a", "2-b"]],
            ["b", ["2-a", "2-b"], true],
            ["c", ["1-a"]],
        ]);
        expect(pickConflictCandidates(map)).toEqual(["a"]);
    });

    it("confirms real _conflicts", () => {
        expect(
            parseConflictedDocs({
                rows: [
                    { id: "a", doc: { _id: "a", _conflicts: ["2-b"] } },
                    { id: "b", doc: { _id: "b" } },
                    { key: "x", error: "not_found" },
                ],
            }),
        ).toEqual(["a"]);
    });

    it("finds validate_doc_update functions", () => {
        expect(
            parseValidators({
                rows: [
                    { doc: { _id: "_design/a", validate_doc_update: "function(){}" } },
                    { doc: { _id: "_design/b", views: {} } },
                    { doc: { _id: "_design/c", validate_doc_update: "  " } },
                ],
            }),
        ).toEqual(["_design/a"]);
    });

    it("caps lists", () => {
        const list = capList(["c", "a", "b"], 2);
        expect(list).toEqual({ total: 3, ids: ["a", "b"] });
    });
});

describe("buildPreviewReport", () => {
    it("says already in sync when nothing changes", () => {
        const report = buildPreviewReport(baseInput());
        expect(report.verdict.level).toBe("in-sync");
        expect(report.issues.filter((issue) => issue.level !== "info")).toEqual([]);
    });

    it("says safe for a clean fast-forward down", () => {
        const report = buildPreviewReport(
            baseInput({
                classification: { ...baseInput().classification!, newDocs: ["a", "b"], updated: ["c"], tombstones: 2 },
            }),
        );
        expect(report.verdict).toMatchObject({ level: "safe", title: "Safe to replicate" });
        expect(report.counts.totalToWrite).toBe(3);
        expect(report.counts.expectedWrites).toBe(5);
    });

    it("asks to review conflicts first", () => {
        const report = buildPreviewReport(
            baseInput({
                classification: {
                    ...baseInput().classification!,
                    conflicts: [
                        { id: "x", sourceRev: "2-a", targetRev: "2-b", winner: "target" },
                        { id: "y", sourceRev: "3-a", targetRev: "2-b", winner: "source" },
                    ],
                },
            }),
        );
        expect(report.verdict).toMatchObject({ level: "review", title: "Review 2 conflicts" });
        const conflict = report.issues.find((issue) => issue.code === "conflicts");
        expect(conflict?.level).toBe("warning");
        expect(conflict?.detail).toContain("1 from the remote");
    });

    it("warns when pushing up, deleting or changing design docs", () => {
        const report = buildPreviewReport(
            baseInput({
                direction: "up",
                classification: {
                    ...baseInput().classification!,
                    updated: ["_design/app"],
                    deleted: ["gone"],
                },
                designDocsAffected: ["_design/app"],
                targetValidators: ["_design/auth"],
            }),
        );
        const codes = report.issues.map((issue) => `${issue.level}:${issue.code}`);
        expect(codes).toEqual(
            expect.arrayContaining([
                "warning:push-to-remote",
                "warning:deletions",
                "warning:design-docs",
                "warning:validators",
            ]),
        );
        expect(report.verdict.level).toBe("review");
        expect(report.issues.find((issue) => issue.code === "push-to-remote")?.title).toBe(
            "Pushing 2 documents to the remote",
        );
    });

    it("blocks on connection failures and keeps blockers first", () => {
        const report = buildPreviewReport(
            baseInput({
                classification: null,
                sourceExists: false,
                connectionFailure: { side: "remote", kind: "auth", message: "Name or password is incorrect." },
                jobs: { sameDirectionState: null, oppositeDirectionState: "running", legacyDocExists: true },
            }),
        );
        expect(report.verdict.level).toBe("blocked");
        expect(report.issues[0]).toMatchObject({ level: "blocker", code: "remote-auth" });
        // source-missing is not claimed when the server could not even be read
        expect(report.issues.some((issue) => issue.code === "source-missing")).toBe(false);
        expect(report.issues.some((issue) => issue.code === "opposite-running")).toBe(true);
    });

    it("blocks a missing source, system databases and a running job", () => {
        expect(buildPreviewReport(baseInput({ sourceExists: false })).verdict.level).toBe("blocked");
        expect(buildPreviewReport(baseInput({ dbName: "_replicator" })).verdict.level).toBe("blocked");
        const running = buildPreviewReport(
            baseInput({ jobs: { sameDirectionState: "running", oppositeDirectionState: null, legacyDocExists: false } }),
        );
        expect(running.verdict).toMatchObject({ level: "blocked", detail: "This replication is already running" });
    });

    it("warns for _users and large runs; informs about a new target", () => {
        const many = Array.from({ length: 10_000 }, (_, index) => `doc-${index}`);
        const report = buildPreviewReport(
            baseInput({
                dbName: "_users",
                targetExists: false,
                classification: { ...baseInput().classification!, newDocs: many },
            }),
        );
        const levels = Object.fromEntries(report.issues.map((issue) => [issue.code, issue.level]));
        expect(levels["users-database"]).toBe("warning");
        expect(levels["large-volume"]).toBe("warning");
        expect(levels["target-created"]).toBe("info");
        expect(report.verdict.level).toBe("review");
    });

    it("mentions a failed previous run", () => {
        const report = buildPreviewReport(
            baseInput({
                jobs: {
                    sameDirectionState: "failed",
                    sameDirectionError: "unauthorized",
                    oppositeDirectionState: null,
                    legacyDocExists: false,
                },
            }),
        );
        expect(report.issues.find((issue) => issue.code === "previous-failed")?.detail).toContain("unauthorized");
    });
});

describe("failure descriptions", () => {
    it("names network errors", () => {
        const error = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
        expect(describeFetchFailure(error, "remote")).toEqual({
            side: "remote",
            kind: "unreachable",
            message: "The host name does not resolve.",
        });
        const timeout = Object.assign(new Error("x"), { name: "TimeoutError" });
        expect(describeFetchFailure(timeout, "remote").kind).toBe("timeout");
    });

    it("turns 401 into a login problem", () => {
        expect(describeHttpFailure(401, '{"error":"unauthorized","reason":"Name or password is incorrect."}', "local")).toEqual({
            side: "local",
            kind: "auth",
            message: "CouchDB says: Name or password is incorrect.",
        });
        expect(describeHttpFailure(500, "boom", "local")).toEqual({ side: "local", kind: "http", message: "HTTP 500: boom" });
    });

    it("never echoes remote HTTP error bodies", () => {
        expect(describeHttpFailure(401, '{"error":"unauthorized","reason":"Name or password is incorrect."}', "remote")).toEqual({
            side: "remote",
            kind: "auth",
            message: "The remote server refused the username or password.",
        });
        expect(describeHttpFailure(500, "secret upstream body", "remote")).toEqual({
            side: "remote",
            kind: "http",
            message: "The remote server returned HTTP 500.",
        });
    });

    it("describes safe-transport failures without leaking details", () => {
        expect(describeFetchFailure(Object.assign(new Error("x"), { code: "blocked-address" }), "remote")).toEqual({
            side: "remote",
            kind: "blocked",
            message: "The remote address is not permitted.",
        });
        expect(describeFetchFailure(Object.assign(new Error("x"), { code: "redirect" }), "remote")).toEqual({
            side: "remote",
            kind: "http",
            message: "The remote server returned an unexpected redirect.",
        });
        expect(describeFetchFailure(Object.assign(new Error("secret"), { cause: { code: "ECONNREFUSED", message: "secret" } }), "remote")).toEqual({
            side: "remote",
            kind: "unreachable",
            message: "The connection was refused (is CouchDB running on that port?).",
        });
    });
});
