import { describe, expect, it } from "vitest";
import {
    buildConflictMatrix,
    countDiff,
    diffJsonValues,
    diffLines,
    diffSequence,
    diffWords,
    findCommonAncestor,
    flattenDiff,
    formatPath,
    jsonEqual,
    jsonKind,
    parseRev,
    previewJson,
    readAttachments,
    revisionAncestry,
    shortRev,
    stableStringify,
    summarizeAttachments,
    visibleMatrixRows,
} from "#database/utils/conflict-diff";

describe("stableStringify / jsonEqual", () => {
    it("ignores object key order but not array order", () => {
        expect(jsonEqual({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
        expect(jsonEqual([1, 2], [2, 1])).toBe(false);
    });

    it("tells absent apart from null", () => {
        expect(stableStringify(undefined)).not.toBe(stableStringify(null));
        expect(jsonEqual(undefined, null)).toBe(false);
    });
});

describe("formatPath", () => {
    it("labels nested paths", () => {
        expect(formatPath(["profile", "links", 2, "odd key"])).toBe('profile.links[2]["odd key"]');
        expect(formatPath([])).toBe("(document)");
    });
});

describe("diffSequence", () => {
    it("finds the longest common subsequence", () => {
        const ops = diffSequence("abcde".split(""), "abxde".split(""));
        expect(ops.map((op) => op.op)).toEqual(["equal", "equal", "delete", "insert", "equal", "equal"]);
    });

    it("falls back to delete-then-insert above the cell limit", () => {
        const ops = diffSequence([1, 2, 3], [4, 5, 6], Object.is, 4);
        expect(ops.map((op) => op.op)).toEqual(["delete", "delete", "delete", "insert", "insert", "insert"]);
    });

    it("handles empty inputs", () => {
        expect(diffSequence([], [1]).map((op) => op.op)).toEqual(["insert"]);
        expect(diffSequence([1], []).map((op) => op.op)).toEqual(["delete"]);
    });
});

describe("diffJsonValues", () => {
    it("reports added, removed and changed fields in nested objects", () => {
        const diff = diffJsonValues(
            { title: "A", meta: { views: 1, tags: ["x"] }, gone: true },
            { title: "B", meta: { views: 1, tags: ["x"], extra: null } },
        );
        expect(diff.kind).toBe("nested");
        const changes = flattenDiff(diff).map((change) => [formatPath(change.path), change.kind]);
        expect(changes).toEqual([
            ["title", "changed"],
            ["meta.extra", "added"],
            ["gone", "removed"],
        ]);
        expect(countDiff(diff)).toEqual({ added: 1, removed: 1, changed: 1 });
    });

    it("matches array elements so one insertion is one change", () => {
        const diff = diffJsonValues({ list: ["b", "c", "d"] }, { list: ["a", "b", "c", "d"] });
        const changes = flattenDiff(diff);
        expect(changes).toHaveLength(1);
        expect(changes[0]).toMatchObject({ kind: "added", path: ["list", 0], after: "a" });
    });

    it("pairs a removed and added element as a change and recurses into objects", () => {
        const diff = diffJsonValues({ items: [{ id: 1, qty: 1 }] }, { items: [{ id: 1, qty: 2 }] });
        expect(flattenDiff(diff)).toEqual([{ path: ["items", 0, "qty"], kind: "changed", before: 1, after: 2 }]);
    });

    it("treats a type change as a change", () => {
        expect(flattenDiff(diffJsonValues({ a: [1] }, { a: { 0: 1 } }))[0]).toMatchObject({ kind: "changed" });
    });

    it("returns same for equal values in any key order", () => {
        expect(diffJsonValues({ a: 1, b: 2 }, { b: 2, a: 1 }).kind).toBe("same");
    });
});

describe("diffWords / diffLines", () => {
    it("marks changed words", () => {
        const segments = diffWords("the quick fox", "the slow fox")!;
        expect(segments.filter((segment) => segment.op !== "equal")).toEqual([
            { op: "delete", text: "quick" },
            { op: "insert", text: "slow" },
        ]);
    });

    it("gives up on very long text", () => {
        expect(diffWords("a ".repeat(3000), "b ".repeat(3000))).toBeNull();
    });

    it("numbers lines on both sides", () => {
        const rows = diffLines("a\nb\nc", "a\nB\nc");
        expect(rows).toEqual([
            { op: "equal", text: "a", beforeLine: 1, afterLine: 1 },
            { op: "delete", text: "b", beforeLine: 2, afterLine: null },
            { op: "insert", text: "B", beforeLine: null, afterLine: 2 },
            { op: "equal", text: "c", beforeLine: 3, afterLine: 3 },
        ]);
    });
});

describe("buildConflictMatrix", () => {
    const winner = { title: "Hello", meta: { views: 3, author: "ana" }, tags: ["a"] };
    const other = { title: "Hello!", meta: { views: 3 }, tags: ["a"], draft: true };
    const third = { title: "Hello", meta: "flat" };

    it("lists the union of fields with per-revision cells", () => {
        const rows = buildConflictMatrix([winner, other]);
        expect(rows.map((row) => [row.key, row.kind, row.status])).toEqual([
            ['["title"]', "leaf", "differs"],
            ['["meta"]', "object", "differs"],
            ['["meta","views"]', "leaf", "same"],
            ['["meta","author"]', "leaf", "differs"],
            ['["tags"]', "leaf", "same"],
            ['["draft"]', "leaf", "differs"],
        ]);
        const author = rows.find((row) => row.label === "author")!;
        expect(author.cells).toEqual([{ present: true, value: "ana" }, { present: false }]);
        expect(rows.find((row) => row.label === "meta")!.differingLeaves).toBe(1);
    });

    it("treats a field that is an object in one revision and not in another as a leaf", () => {
        const rows = buildConflictMatrix([winner, third]);
        expect(rows.find((row) => row.label === "meta")).toMatchObject({ kind: "leaf", status: "differs" });
    });

    it("filters to differences and hides collapsed children", () => {
        const rows = buildConflictMatrix([winner, other]);
        expect(visibleMatrixRows(rows, { differencesOnly: true }).map((row) => row.label)).toEqual(["title", "meta", "author", "draft"]);
        expect(
            visibleMatrixRows(rows, { differencesOnly: false, collapsed: new Set(['["meta"]']) }).map((row) => row.label),
        ).toEqual(["title", "meta", "tags", "draft"]);
    });

    it("handles three or more revisions", () => {
        const rows = buildConflictMatrix([winner, other, third]);
        expect(rows.find((row) => row.label === "title")!.cells.map((cell) => cell.value)).toEqual(["Hello", "Hello!", "Hello"]);
    });
});

describe("attachments", () => {
    it("summarizes stubs and flags different content", () => {
        const a = readAttachments({ "a.png": { content_type: "image/png", length: 10, digest: "md5-A", revpos: 2, stub: true } });
        const b = readAttachments({
            "a.png": { content_type: "image/png", length: 12, digest: "md5-B", revpos: 3, stub: true },
            "b.txt": { content_type: "text/plain", length: 1, digest: "md5-C", stub: true },
        });
        expect(a["a.png"]).toEqual({ name: "a.png", contentType: "image/png", length: 10, digest: "md5-A", revpos: 2 });
        const summary = summarizeAttachments([a, b]);
        expect(summary.differs).toBe(true);
        expect(summary.rows.map((row) => [row.name, row.status])).toEqual([
            ["a.png", "differs"],
            ["b.txt", "differs"],
        ]);
        expect(summarizeAttachments([a, a]).differs).toBe(false);
        expect(summarizeAttachments([{}, {}]).rows).toEqual([]);
    });
});

describe("revisions", () => {
    it("parses and shortens revision ids", () => {
        expect(parseRev("12-abcdef0123456789")).toEqual({ generation: 12, hash: "abcdef0123456789" });
        expect(parseRev("nope")).toBeNull();
        expect(shortRev("3-abcdef0123456789")).toBe("3-abcdef0");
    });

    it("expands _revisions and finds the common ancestor", () => {
        const a = revisionAncestry({ start: 4, ids: ["d", "c", "b", "a"] });
        const b = revisionAncestry({ start: 3, ids: ["x", "b", "a"] });
        expect(a).toEqual(["4-d", "3-c", "2-b", "1-a"]);
        expect(findCommonAncestor(a, b)).toBe("2-b");
        expect(findCommonAncestor(["2-q"], ["2-r"])).toBeNull();
        expect(revisionAncestry(undefined)).toEqual([]);
    });
});

describe("previews", () => {
    it("cuts long values and names kinds", () => {
        expect(previewJson("x".repeat(500), 10)).toHaveLength(10);
        expect(jsonKind({ present: false })).toBe("absent");
        expect(jsonKind({ present: true, value: [1] })).toBe("array");
        expect(jsonKind({ present: true, value: null })).toBe("null");
    });
});
