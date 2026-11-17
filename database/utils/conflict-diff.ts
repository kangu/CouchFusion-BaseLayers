/**
 * Pure, side-effect-free diff helpers for the datasync conflict resolver.
 *
 * Compares the leaf revisions of one conflicted CouchDB document: a value tree diff
 * (nested objects and arrays, added / removed / changed), a field matrix across any number
 * of revisions (the side-by-side view and per-field picking), word and line diffs for the
 * unified and raw views, attachment summaries and revision metadata (generation, ancestry).
 *
 * Nothing here talks to CouchDB; see `conflict-resolution.ts` for the resolution plan and
 * `conflict-couch.ts` for the CouchDB calls.
 */

export type JsonPath = Array<string | number>;

/** True for `{}`-style objects (not arrays, not null). */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * JSON with object keys sorted, so two values that only differ in key order compare equal.
 * `undefined` (an absent value) is encoded as a marker that no JSON value can produce.
 */
export const stableStringify = (value: unknown): string => {
    if (value === undefined) return "\u0000undefined";
    if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item ?? null)).join(",")}]`;
    if (isPlainObject(value)) {
        const keys = Object.keys(value)
            .filter((key) => value[key] !== undefined)
            .sort();
        return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value) ?? "null";
};

/** Deep equality for JSON values, ignoring object key order. */
export const jsonEqual = (a: unknown, b: unknown): boolean => stableStringify(a) === stableStringify(b);

/** Stable map key for a path. */
export const pathKey = (path: JsonPath): string => JSON.stringify(path);

/** `profile.links[2]["odd key"]` style label for a path. */
export const formatPath = (path: JsonPath): string => {
    if (!path.length) return "(document)";
    return path
        .map((segment, index) => {
            if (typeof segment === "number") return `[${segment}]`;
            if (/^[A-Za-z_$][\w$]*$/.test(segment)) return index === 0 ? segment : `.${segment}`;
            return `[${JSON.stringify(segment)}]`;
        })
        .join("");
};

// == sequence diff ==

export type SequenceOp<T> =
    | { op: "equal"; a: T; b: T; ai: number; bi: number }
    | { op: "delete"; a: T; ai: number }
    | { op: "insert"; b: T; bi: number };

/** Above this many DP cells the middle part falls back to "all removed, then all added". */
const MAX_DIFF_CELLS = 2_000_000;

/**
 * Longest-common-subsequence diff of two sequences. Common prefix and suffix are trimmed
 * first; a middle part too large for the DP table is reported as delete-then-insert.
 */
export const diffSequence = <T>(
    a: readonly T[],
    b: readonly T[],
    equals: (x: T, y: T) => boolean = Object.is,
    maxCells = MAX_DIFF_CELLS,
): SequenceOp<T>[] => {
    let start = 0;
    while (start < a.length && start < b.length && equals(a[start]!, b[start]!)) start += 1;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && equals(a[endA - 1]!, b[endB - 1]!)) {
        endA -= 1;
        endB -= 1;
    }

    const ops: SequenceOp<T>[] = [];
    for (let i = 0; i < start; i += 1) ops.push({ op: "equal", a: a[i]!, b: b[i]!, ai: i, bi: i });

    const n = endA - start;
    const m = endB - start;
    if (n > 0 && m > 0 && (n + 1) * (m + 1) <= maxCells) {
        // suffix LCS lengths so the walk below can go forward
        const width = m + 1;
        const table = new Uint32Array((n + 1) * width);
        for (let i = n - 1; i >= 0; i -= 1) {
            for (let j = m - 1; j >= 0; j -= 1) {
                table[i * width + j] = equals(a[start + i]!, b[start + j]!)
                    ? table[(i + 1) * width + j + 1]! + 1
                    : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
            }
        }
        let i = 0;
        let j = 0;
        while (i < n && j < m) {
            if (equals(a[start + i]!, b[start + j]!)) {
                ops.push({ op: "equal", a: a[start + i]!, b: b[start + j]!, ai: start + i, bi: start + j });
                i += 1;
                j += 1;
            } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) {
                ops.push({ op: "delete", a: a[start + i]!, ai: start + i });
                i += 1;
            } else {
                ops.push({ op: "insert", b: b[start + j]!, bi: start + j });
                j += 1;
            }
        }
        for (; i < n; i += 1) ops.push({ op: "delete", a: a[start + i]!, ai: start + i });
        for (; j < m; j += 1) ops.push({ op: "insert", b: b[start + j]!, bi: start + j });
    } else {
        for (let i = start; i < endA; i += 1) ops.push({ op: "delete", a: a[i]!, ai: i });
        for (let j = start; j < endB; j += 1) ops.push({ op: "insert", b: b[j]!, bi: j });
    }

    for (let k = 0; k < a.length - endA; k += 1) {
        ops.push({ op: "equal", a: a[endA + k]!, b: b[endB + k]!, ai: endA + k, bi: endB + k });
    }
    return ops;
};

// == value tree diff ==

export type ValueDiffKind = "same" | "added" | "removed" | "changed" | "nested";

export interface ValueDiff {
    path: JsonPath;
    kind: ValueDiffKind;
    /** Present in the "before" value (false for added). */
    hasBefore: boolean;
    hasAfter: boolean;
    before?: unknown;
    after?: unknown;
    /** For objects and arrays that were compared member by member. */
    container?: "object" | "array";
    children?: ValueDiff[];
}

const sameContainer = (a: unknown, b: unknown): "object" | "array" | null => {
    if (Array.isArray(a) && Array.isArray(b)) return "array";
    if (isPlainObject(a) && isPlainObject(b)) return "object";
    return null;
};

const leafDiff = (path: JsonPath, hasBefore: boolean, before: unknown, hasAfter: boolean, after: unknown): ValueDiff => {
    if (!hasBefore) return { path, kind: "added", hasBefore, hasAfter, after };
    if (!hasAfter) return { path, kind: "removed", hasBefore, hasAfter, before };
    const container = sameContainer(before, after);
    if (container) return diffJsonValues(before, after, path);
    return { path, kind: jsonEqual(before, after) ? "same" : "changed", hasBefore, hasAfter, before, after };
};

/**
 * Field-level diff of two JSON values. Objects are compared key by key; arrays element by
 * element with an LCS match, so an inserted element shows as one "added" entry instead of
 * every later element "changed". A removed + added pair at the same spot is shown as one
 * "changed" entry (and compared recursively when both are objects or arrays).
 */
export const diffJsonValues = (before: unknown, after: unknown, path: JsonPath = []): ValueDiff => {
    const container = sameContainer(before, after);
    if (!container) {
        return {
            path,
            kind: jsonEqual(before, after) ? "same" : "changed",
            hasBefore: true,
            hasAfter: true,
            before,
            after,
        };
    }

    const children: ValueDiff[] = [];
    if (container === "object") {
        const a = before as Record<string, unknown>;
        const b = after as Record<string, unknown>;
        const keys = [...Object.keys(a), ...Object.keys(b).filter((key) => !(key in a))];
        for (const key of keys) {
            children.push(leafDiff([...path, key], key in a, a[key], key in b, b[key]));
        }
    } else {
        const a = before as unknown[];
        const b = after as unknown[];
        const encodedA = a.map(stableStringify);
        const encodedB = b.map(stableStringify);
        const ops = diffSequence(
            a.map((_, index) => index),
            b.map((_, index) => index),
            (x, y) => encodedA[x] === encodedB[y],
        );
        let index = 0;
        while (index < ops.length) {
            const op = ops[index]!;
            if (op.op === "equal") {
                children.push({ path: [...path, op.bi], kind: "same", hasBefore: true, hasAfter: true, before: a[op.ai], after: b[op.bi] });
                index += 1;
                continue;
            }
            // collect one run of deletes and inserts, pair them up position by position
            const deletes: number[] = [];
            const inserts: number[] = [];
            while (index < ops.length && ops[index]!.op !== "equal") {
                const current = ops[index]!;
                if (current.op === "delete") deletes.push(current.ai);
                if (current.op === "insert") inserts.push(current.bi);
                index += 1;
            }
            const paired = Math.min(deletes.length, inserts.length);
            for (let k = 0; k < paired; k += 1) {
                children.push(leafDiff([...path, inserts[k]!], true, a[deletes[k]!], true, b[inserts[k]!]));
            }
            for (let k = paired; k < deletes.length; k += 1) {
                children.push({ path: [...path, deletes[k]!], kind: "removed", hasBefore: true, hasAfter: false, before: a[deletes[k]!] });
            }
            for (let k = paired; k < inserts.length; k += 1) {
                children.push({ path: [...path, inserts[k]!], kind: "added", hasBefore: false, hasAfter: true, after: b[inserts[k]!] });
            }
        }
    }

    const changed = children.some((child) => child.kind !== "same");
    return { path, kind: changed ? "nested" : "same", hasBefore: true, hasAfter: true, before, after, container, children };
};

export interface FlatChange {
    path: JsonPath;
    kind: Exclude<ValueDiffKind, "same" | "nested">;
    before?: unknown;
    after?: unknown;
}

/** The leaf changes of a diff, in document order (what the unified view lists). */
export const flattenDiff = (diff: ValueDiff): FlatChange[] => {
    if (diff.kind === "same") return [];
    if (diff.kind === "nested") return (diff.children ?? []).flatMap(flattenDiff);
    return [{ path: diff.path, kind: diff.kind, before: diff.before, after: diff.after }];
};

/** Added / removed / changed counts of a diff. */
export const countDiff = (diff: ValueDiff): { added: number; removed: number; changed: number } => {
    const counts = { added: 0, removed: 0, changed: 0 };
    for (const change of flattenDiff(diff)) counts[change.kind] += 1;
    return counts;
};

// == text diffs ==

export interface TextSegment {
    op: "equal" | "insert" | "delete";
    text: string;
}

const MAX_WORD_TOKENS = 4000;

const mergeSegments = (ops: SequenceOp<string>[]): TextSegment[] => {
    const segments: TextSegment[] = [];
    for (const op of ops) {
        const text = op.op === "insert" ? op.b : op.a;
        const last = segments[segments.length - 1];
        if (last && last.op === op.op) last.text += text;
        else segments.push({ op: op.op, text });
    }
    return segments;
};

/**
 * Word-level diff of two strings (whitespace kept as its own tokens). Returns null when the
 * strings are too long to diff usefully; the caller then shows both values plainly.
 */
export const diffWords = (before: string, after: string): TextSegment[] | null => {
    const tokenize = (text: string) => text.split(/(\s+|[.,;:!?()[\]{}"'`/\\-])/).filter((token) => token !== "");
    const a = tokenize(before);
    const b = tokenize(after);
    if (a.length + b.length > MAX_WORD_TOKENS) return null;
    return mergeSegments(diffSequence(a, b));
};

export interface LineDiffRow {
    op: "equal" | "insert" | "delete";
    text: string;
    /** 1-based line numbers; null on the side the line does not exist. */
    beforeLine: number | null;
    afterLine: number | null;
}

/** Line diff (raw JSON view). */
export const diffLines = (before: string, after: string): LineDiffRow[] =>
    diffSequence(before.split("\n"), after.split("\n")).map((op) =>
        op.op === "equal"
            ? { op: "equal", text: op.a, beforeLine: op.ai + 1, afterLine: op.bi + 1 }
            : op.op === "delete"
              ? { op: "delete", text: op.a, beforeLine: op.ai + 1, afterLine: null }
              : { op: "insert", text: op.b, beforeLine: null, afterLine: op.bi + 1 },
    );

// == field matrix (N revisions side by side) ==

export interface MatrixCell {
    present: boolean;
    value?: unknown;
}

export interface MatrixRow {
    key: string;
    path: JsonPath;
    /** Last path segment as shown in the tree. */
    label: string;
    depth: number;
    parentKey: string | null;
    /** "object": every present value is an object, so the row has child rows. */
    kind: "object" | "leaf";
    cells: MatrixCell[];
    /** "differs" when at least two revisions disagree (including present vs absent). */
    status: "same" | "differs";
    /** Differing leaf rows below an object row. */
    differingLeaves: number;
}

const cellsEqual = (cells: MatrixCell[]): boolean => {
    const first = cells[0];
    if (!first) return true;
    const encodedFirst = first.present ? stableStringify(first.value) : null;
    return cells.every((cell) => cell.present === first.present && (!cell.present || stableStringify(cell.value) === encodedFirst));
};

/**
 * Rows for every field path across the given document bodies (winner first), depth first in
 * first-seen key order. Arrays are leaves (picked as a whole), objects are expanded.
 */
export const buildConflictMatrix = (bodies: readonly unknown[]): MatrixRow[] => {
    const rows: MatrixRow[] = [];
    const visit = (values: MatrixCell[], path: JsonPath, depth: number, parentKey: string | null): number => {
        const keys: string[] = [];
        const seen = new Set<string>();
        for (const cell of values) {
            if (!cell.present || !isPlainObject(cell.value)) continue;
            for (const key of Object.keys(cell.value)) {
                if (!seen.has(key)) {
                    seen.add(key);
                    keys.push(key);
                }
            }
        }
        let differing = 0;
        for (const key of keys) {
            const childPath = [...path, key];
            const cells: MatrixCell[] = values.map((cell) =>
                cell.present && isPlainObject(cell.value) && key in cell.value
                    ? { present: true, value: cell.value[key] }
                    : { present: false },
            );
            const present = cells.filter((cell) => cell.present);
            const isObject = present.length > 0 && present.every((cell) => isPlainObject(cell.value));
            const row: MatrixRow = {
                key: pathKey(childPath),
                path: childPath,
                label: key,
                depth,
                parentKey,
                kind: isObject ? "object" : "leaf",
                cells,
                status: cellsEqual(cells) ? "same" : "differs",
                differingLeaves: 0,
            };
            rows.push(row);
            if (isObject) {
                row.differingLeaves = visit(cells, childPath, depth + 1, row.key);
                // an object present on one side only differs even when it has no keys
                if (row.status === "differs" && row.differingLeaves === 0) row.differingLeaves = 1;
                differing += row.differingLeaves;
            } else if (row.status === "differs") {
                differing += 1;
            }
        }
        return differing;
    };
    visit(bodies.map((value) => ({ present: true, value })), [], 0, null);
    return rows;
};

/**
 * Rows to show: with `differencesOnly`, a row stays when it differs, plus the object rows
 * above it; `collapsed` hides the children of the given object rows.
 */
export const visibleMatrixRows = (
    rows: readonly MatrixRow[],
    options: { differencesOnly: boolean; collapsed?: ReadonlySet<string> },
): MatrixRow[] => {
    const hiddenParents = new Set<string>();
    const result: MatrixRow[] = [];
    for (const row of rows) {
        if (row.parentKey && hiddenParents.has(row.parentKey)) {
            hiddenParents.add(row.key);
            continue;
        }
        if (options.differencesOnly && row.status === "same") {
            hiddenParents.add(row.key);
            continue;
        }
        result.push(row);
        if (options.collapsed?.has(row.key)) hiddenParents.add(row.key);
    }
    return result;
};

// == attachments ==

export interface AttachmentInfo {
    name: string;
    contentType: string | null;
    length: number | null;
    digest: string | null;
    revpos: number | null;
}

export interface AttachmentRow {
    name: string;
    cells: Array<AttachmentInfo | null>;
    status: "same" | "differs";
}

/** `_attachments` stubs of one revision -> readable entries. */
export const readAttachments = (value: unknown): Record<string, AttachmentInfo> => {
    const result: Record<string, AttachmentInfo> = {};
    if (!isPlainObject(value)) return result;
    for (const [name, raw] of Object.entries(value)) {
        if (!isPlainObject(raw)) continue;
        result[name] = {
            name,
            contentType: typeof raw.content_type === "string" ? raw.content_type : null,
            length: typeof raw.length === "number" ? raw.length : typeof raw.data === "string" ? Math.floor((raw.data.length * 3) / 4) : null,
            digest: typeof raw.digest === "string" ? raw.digest : null,
            revpos: typeof raw.revpos === "number" ? raw.revpos : null,
        };
    }
    return result;
};

/** Attachment names across revisions and whether their content (digest) differs. */
export const summarizeAttachments = (
    perRevision: ReadonlyArray<Record<string, AttachmentInfo>>,
): { rows: AttachmentRow[]; differs: boolean } => {
    const names: string[] = [];
    for (const attachments of perRevision) {
        for (const name of Object.keys(attachments)) if (!names.includes(name)) names.push(name);
    }
    names.sort((x, y) => x.localeCompare(y));
    const rows = names.map((name): AttachmentRow => {
        const cells = perRevision.map((attachments) => attachments[name] ?? null);
        const first = cells[0];
        const same = cells.every((cell) => (cell === null) === (first === null) && (!cell || cell.digest === first?.digest));
        return { name, cells, status: same ? "same" : "differs" };
    });
    return { rows, differs: rows.some((row) => row.status === "differs") };
};

// == revisions ==

/** "3-abc…" -> { generation: 3, hash: "abc…" }; null when it is not a revision id. */
export const parseRev = (rev: string): { generation: number; hash: string } | null => {
    const match = /^(\d+)-(.+)$/.exec(rev);
    if (!match) return null;
    return { generation: Number(match[1]), hash: match[2]! };
};

/** "3-1a2b3c4" (generation plus the first 7 hash characters). */
export const shortRev = (rev: string): string => {
    const parsed = parseRev(rev);
    return parsed ? `${parsed.generation}-${parsed.hash.slice(0, 7)}` : rev;
};

/** Generation of a revision id (0 when unreadable). */
export const revGenerationOf = (rev: string): number => parseRev(rev)?.generation ?? 0;

/** `_revisions` ({ start, ids }) -> full revision ids, newest first. */
export const revisionAncestry = (revisions: unknown): string[] => {
    if (!isPlainObject(revisions) || typeof revisions.start !== "number" || !Array.isArray(revisions.ids)) return [];
    const start = revisions.start;
    return revisions.ids.filter((id): id is string => typeof id === "string").map((id, index) => `${start - index}-${id}`);
};

/** The newest revision two branches share (from their ancestries), or null when unknown. */
export const findCommonAncestor = (a: readonly string[], b: readonly string[]): string | null => {
    const other = new Set(b);
    return a.find((rev) => other.has(rev)) ?? null;
};

// == previews ==

export type JsonKind = "string" | "number" | "boolean" | "null" | "array" | "object" | "absent";

/** Display type of a value. */
export const jsonKind = (cell: MatrixCell | { present: boolean; value?: unknown }): JsonKind => {
    if (!cell.present) return "absent";
    const value = cell.value;
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    if (typeof value === "object") return "object";
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return typeof value as JsonKind;
    return "null";
};

/** One-line JSON for a cell, cut at `max` characters. */
export const previewJson = (value: unknown, max = 160): string => {
    const text = JSON.stringify(value) ?? "undefined";
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** Pretty JSON with object keys in their original order. */
export const prettyJson = (value: unknown): string => JSON.stringify(value, null, 2) ?? "";
