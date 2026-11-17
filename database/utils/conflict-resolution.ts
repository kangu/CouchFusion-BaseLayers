/**
 * Pure model of CouchDB conflict resolution for the datasync admin.
 *
 * A conflicted document has one winning leaf revision and one or more other live leaves
 * (`_conflicts`). Resolving it, the CouchDB way, means:
 *   1. write the chosen / merged body as a new revision on top of ONE live leaf (the "base"),
 *      `PUT /db/doc` with `_rev: <base>` (skipped when the body is unchanged), then
 *   2. delete every other live leaf (`DELETE /db/doc?rev=<leaf>`), so `_conflicts` is empty.
 * Writing first means the merged data is stored before anything is discarded.
 *
 * This module builds and checks that plan (inputs, merged JSON, warnings, values that would
 * only survive in the backup), merges per field, and turns call results into an outcome.
 * It performs no I/O; `conflict-couch.ts` runs the plan against CouchDB.
 */
import {
    buildConflictMatrix,
    formatPath,
    isPlainObject,
    jsonEqual,
    readAttachments,
    revGenerationOf,
    revisionAncestry,
    summarizeAttachments,
    type AttachmentInfo,
    type JsonPath,
} from "./conflict-diff";

export type ConflictSide = "local" | "remote";

// == input validation ==

const SYSTEM_DBS = new Set(["_users", "_replicator", "_global_changes"]);

/** CouchDB database name rules (plus the system databases). */
export const isValidDbName = (name: unknown): name is string =>
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 238 &&
    (SYSTEM_DBS.has(name) || /^[a-z][a-z0-9_$()+/-]*$/.test(name));

/**
 * Document ids that can hold conflicts: any non-empty id, `_design/*` included. `_local/*`
 * docs never replicate (no conflicts) and other `_` ids are reserved.
 */
export const isValidDocId = (id: unknown): id is string =>
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 2048 &&
    !/[\u0000]/.test(id) &&
    (!id.startsWith("_") || (id.startsWith("_design/") && id.length > "_design/".length));

/** `<generation>-<hash>` revision ids. */
export const isValidRev = (rev: unknown): rev is string =>
    typeof rev === "string" && rev.length <= 100 && /^[1-9]\d{0,9}-[0-9A-Za-z]{1,64}$/.test(rev);

/** Distinct valid revisions, or null when the list is not an array of valid revisions. */
export const readRevList = (value: unknown, { max = 200, allowEmpty = true } = {}): string[] | null => {
    if (!Array.isArray(value) || value.length > max) return null;
    if (!value.every(isValidRev)) return null;
    const unique = [...new Set(value as string[])];
    if (!allowEmpty && !unique.length) return null;
    return unique;
};

/** URL path segment of a doc id; keeps the `_design/` slash readable for CouchDB. */
export const docPathSegment = (id: string): string =>
    id.startsWith("_design/") ? `_design/${encodeURIComponent(id.slice("_design/".length))}` : encodeURIComponent(id);

// == listing ==

export interface ConflictListItem {
    id: string;
    winnerRev: string;
    /** Live non-winning leaves (`_conflicts`). */
    conflictRevs: string[];
    isDesign: boolean;
}

export interface ConflictListResponse {
    dbName: string;
    side: ConflictSide;
    /** False when the database does not exist on that side. */
    exists: boolean;
    total: number;
    items: ConflictListItem[];
    /** True when `items` was capped (total is still exact). */
    truncated: boolean;
    /** Docs with more than one leaf (the candidates checked for `_conflicts`). */
    candidates: number;
    /** Set when not every candidate could be checked. */
    partial: string | null;
    scannedAt: string;
    durationMs: number;
}

/** `_all_docs?include_docs=true&conflicts=true` rows -> conflicted docs, sorted by id. */
export const parseConflictListRows = (payload: unknown): ConflictListItem[] => {
    const rows = (payload as { rows?: unknown })?.rows;
    if (!Array.isArray(rows)) return [];
    const items: ConflictListItem[] = [];
    for (const row of rows) {
        const doc = (row as { doc?: Record<string, unknown> | null })?.doc;
        if (!doc || typeof doc._id !== "string" || typeof doc._rev !== "string") continue;
        const conflicts = Array.isArray(doc._conflicts) ? doc._conflicts.filter(isValidRev) : [];
        if (!conflicts.length) continue;
        items.push({ id: doc._id, winnerRev: doc._rev, conflictRevs: sortRevsNewestFirst(conflicts), isDesign: doc._id.startsWith("_design/") });
    }
    return items.sort((a, b) => a.id.localeCompare(b.id));
};

/** Newest generation first, then by hash (CouchDB's own order for equal generations is descending hash). */
export const sortRevsNewestFirst = (revs: readonly string[]): string[] =>
    [...revs].sort((a, b) => revGenerationOf(b) - revGenerationOf(a) || (a < b ? 1 : a > b ? -1 : 0));

// == one document ==

export type RevisionRole = "winner" | "conflict" | "deleted";

export interface ConflictRevision {
    rev: string;
    generation: number;
    role: RevisionRole;
    deleted: boolean;
    /** The revision body could not be read (e.g. it changed meanwhile). */
    missing: boolean;
    /** User fields only (no `_id`, `_rev`, `_attachments`, `_conflicts`…). */
    body: Record<string, unknown>;
    /** The document exactly as CouchDB returned it (raw JSON view, backups). */
    raw: Record<string, unknown> | null;
    attachments: Record<string, AttachmentInfo>;
    /** Full revision ids from `_revisions`, newest first. */
    ancestry: string[];
}

export interface ConflictDocSnapshot {
    dbName: string;
    side: ConflictSide;
    id: string;
    fetchedAt: string;
    winner: ConflictRevision;
    /** Live non-winning leaves, newest first. */
    conflicts: ConflictRevision[];
    /** Deleted leaves (`_deleted_conflicts`): already resolved branches, shown for context. */
    deletedLeaves: ConflictRevision[];
}

/** Top-level special fields that CouchDB manages; the resolver never copies them into a body. */
export const COUCH_META_FIELDS = [
    "_id",
    "_rev",
    "_deleted",
    "_attachments",
    "_conflicts",
    "_deleted_conflicts",
    "_revisions",
    "_revs_info",
    "_local_seq",
] as const;

/** The user fields of a document. */
export const stripCouchMeta = (doc: Record<string, unknown> | null | undefined): Record<string, unknown> => {
    const body: Record<string, unknown> = {};
    if (!doc) return body;
    for (const [key, value] of Object.entries(doc)) {
        if (!(COUCH_META_FIELDS as readonly string[]).includes(key)) body[key] = value;
    }
    return body;
};

/** One leaf as the resolver shows it. */
export const toConflictRevision = (rev: string, raw: Record<string, unknown> | null, role: RevisionRole): ConflictRevision => ({
    rev,
    generation: revGenerationOf(rev),
    role,
    deleted: role === "deleted" || raw?._deleted === true,
    missing: raw === null,
    body: stripCouchMeta(raw),
    raw,
    attachments: readAttachments(raw?._attachments),
    ancestry: revisionAncestry(raw?._revisions),
});

/**
 * Builds the snapshot from the current document (`?conflicts=true&deleted_conflicts=true&revs=true`)
 * and the bodies of its other leaves (`open_revs`), keyed by revision (null = could not be read).
 */
export const buildConflictSnapshot = (input: {
    dbName: string;
    side: ConflictSide;
    current: Record<string, unknown>;
    leaves: Record<string, Record<string, unknown> | null>;
    fetchedAt?: string;
}): ConflictDocSnapshot => {
    const { current } = input;
    const conflictRevs = Array.isArray(current._conflicts) ? current._conflicts.filter(isValidRev) : [];
    const deletedRevs = Array.isArray(current._deleted_conflicts) ? current._deleted_conflicts.filter(isValidRev) : [];
    return {
        dbName: input.dbName,
        side: input.side,
        id: String(current._id ?? ""),
        fetchedAt: input.fetchedAt ?? new Date().toISOString(),
        winner: toConflictRevision(String(current._rev ?? ""), current, "winner"),
        conflicts: sortRevsNewestFirst(conflictRevs).map((rev) => toConflictRevision(rev, input.leaves[rev] ?? null, "conflict")),
        deletedLeaves: sortRevsNewestFirst(deletedRevs).map((rev) => toConflictRevision(rev, input.leaves[rev] ?? null, "deleted")),
    };
};

/** Winner first, then the other live leaves: the columns of the comparison. */
export const liveRevisions = (snapshot: ConflictDocSnapshot): ConflictRevision[] => [snapshot.winner, ...snapshot.conflicts];

/** Revision ids of all live leaves. */
export const liveLeafRevs = (snapshot: ConflictDocSnapshot): string[] => liveRevisions(snapshot).map((revision) => revision.rev);

// == merging ==

/** Deep copy of a JSON value. */
export const cloneJson = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

/** The value at `path` (and whether it exists). */
export const getAtPath = (root: unknown, path: JsonPath): { present: boolean; value?: unknown } => {
    let current: unknown = root;
    for (const segment of path) {
        if (typeof segment === "number") {
            if (!Array.isArray(current) || segment < 0 || segment >= current.length) return { present: false };
            current = current[segment];
        } else {
            if (!isPlainObject(current) || !(segment in current)) return { present: false };
            current = current[segment];
        }
    }
    return { present: true, value: current };
};

/** A copy of `root` with `path` set to `value`; missing objects on the way are created. */
export const setAtPath = (root: Record<string, unknown>, path: JsonPath, value: unknown): Record<string, unknown> => {
    if (!path.length) return isPlainObject(value) ? cloneJson(value) : root;
    const write = (node: unknown, index: number): unknown => {
        const segment = path[index]!;
        const last = index === path.length - 1;
        if (typeof segment === "number") {
            const list = Array.isArray(node) ? [...node] : [];
            list[segment] = last ? cloneJson(value) : write(list[segment], index + 1);
            return list;
        }
        const object = isPlainObject(node) ? { ...node } : {};
        object[segment] = last ? cloneJson(value) : write(object[segment], index + 1);
        return object;
    };
    return write(root, 0) as Record<string, unknown>;
};

/** A copy of `root` without `path` (unchanged when the path does not exist). */
export const deleteAtPath = (root: Record<string, unknown>, path: JsonPath): Record<string, unknown> => {
    if (!path.length || !getAtPath(root, path).present) return root;
    const remove = (node: unknown, index: number): unknown => {
        const segment = path[index]!;
        const last = index === path.length - 1;
        if (typeof segment === "number" && Array.isArray(node)) {
            const list = [...node];
            if (last) list.splice(segment, 1);
            else list[segment] = remove(list[segment], index + 1);
            return list;
        }
        if (typeof segment === "string" && isPlainObject(node)) {
            const object = { ...node };
            if (last) delete object[segment];
            else object[segment] = remove(object[segment], index + 1);
            return object;
        }
        return node;
    };
    return remove(root, 0) as Record<string, unknown>;
};

/** Takes the value at `path` from `source` into `result` (removes it when `source` lacks it). */
export const takeFromRevision = (
    result: Record<string, unknown>,
    path: JsonPath,
    source: Record<string, unknown>,
): Record<string, unknown> => {
    const found = getAtPath(source, path);
    return found.present ? setAtPath(result, path, found.value) : deleteAtPath(result, path);
};

/** Indexes of the revisions whose value at `path` equals the result's (presence included). */
export const revisionsMatchingResult = (
    result: Record<string, unknown>,
    path: JsonPath,
    bodies: ReadonlyArray<Record<string, unknown>>,
): number[] => {
    const mine = getAtPath(result, path);
    const matches: number[] = [];
    bodies.forEach((body, index) => {
        const theirs = getAtPath(body, path);
        if (theirs.present === mine.present && (!mine.present || jsonEqual(theirs.value, mine.value))) matches.push(index);
    });
    return matches;
};

// == merged JSON editor ==

export interface MergedJsonCheck {
    ok: boolean;
    value?: Record<string, unknown>;
    error?: string;
    /** 1-based position of a syntax error, when known. */
    line?: number;
    column?: number;
    warnings: string[];
}

/** Line and column of a character offset. */
const positionOf = (text: string, offset: number): { line: number; column: number } => {
    const before = text.slice(0, Math.max(0, offset));
    const lines = before.split("\n");
    return { line: lines.length, column: lines[lines.length - 1]!.length + 1 };
};

/** Where `JSON.parse` failed, from the engine's message (V8 / JSC / SpiderMonkey styles). */
export const locateJsonError = (text: string, message: string): { line?: number; column?: number } => {
    const lineColumn = /line (\d+) column (\d+)/i.exec(message);
    if (lineColumn) return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
    const position = /position (\d+)/i.exec(message);
    if (position) return positionOf(text, Number(position[1]));
    if (/unexpected end/i.test(message)) return positionOf(text, text.length);
    return {};
};

const IGNORED_META = new Set(["_id", "_rev", "_attachments", "_conflicts", "_deleted_conflicts", "_revisions", "_revs_info", "_local_seq"]);

/**
 * Validates the merged result typed in the JSON editor: valid JSON, an object, `_id` (if
 * given) equal to the doc id, no `_deleted` and no other top-level `_` fields (CouchDB rejects
 * them). Managed fields (`_rev`, `_attachments`…) are dropped with a warning.
 */
export const checkMergedJson = (text: string, docId: string): MergedJsonCheck => {
    if (!text.trim()) return { ok: false, error: "The merged result is empty.", warnings: [] };
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid JSON.";
        return { ok: false, error: `Invalid JSON: ${message}`, ...locateJsonError(text, message), warnings: [] };
    }
    if (!isPlainObject(parsed)) {
        return { ok: false, error: "The merged result must be a JSON object ({ … }).", warnings: [] };
    }
    const warnings: string[] = [];
    const value: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(parsed)) {
        if (key === "_id") {
            if (field !== docId) return { ok: false, error: `"_id" must stay "${docId}" (or be left out).`, warnings };
            continue;
        }
        if (key === "_deleted") {
            return { ok: false, error: "Remove \"_deleted\". To delete the document, choose \"Delete the document\" instead.", warnings };
        }
        if (IGNORED_META.has(key)) {
            warnings.push(
                key === "_attachments"
                    ? "\"_attachments\" is ignored: the base revision's attachments are kept."
                    : `"${key}" is ignored: CouchDB sets it.`,
            );
            continue;
        }
        if (key.startsWith("_")) {
            return { ok: false, error: `CouchDB rejects top-level fields that start with "_" ("${key}").`, warnings };
        }
        value[key] = field;
    }
    return { ok: true, value, warnings };
};

// == resolution plan ==

export type ResolutionMode = "merge" | "delete";

/** What the server is asked to do; it re-checks `expectedLeaves` before writing anything. */
export interface ResolutionPlan {
    docId: string;
    mode: ResolutionMode;
    /** The live leaf the merged body is written on top of (merge mode). */
    baseRev: string;
    /** Every live leaf the user saw (winner + `_conflicts`). */
    expectedLeaves: string[];
    /** The new body, or null to keep the base revision as it is. */
    write: { body: Record<string, unknown> } | null;
    /** Live leaves to delete, non-winning first. */
    discard: string[];
}

export type ResolutionWarningCode =
    | "attachments-differ"
    | "base-not-winner"
    | "base-missing"
    | "remote-write"
    | "design-doc"
    | "delete-document"
    | "dropped-values";

export interface ResolutionWarning {
    code: ResolutionWarningCode;
    level: "danger" | "warning" | "info";
    title: string;
    detail?: string;
}

/** A value that exists in a discarded revision but not in the result. */
export interface DroppedValue {
    path: JsonPath;
    label: string;
    revs: string[];
}

export interface PlanBuild {
    ok: boolean;
    error?: string;
    plan?: ResolutionPlan;
    warnings: ResolutionWarning[];
    droppedValues: DroppedValue[];
}

/**
 * Fields whose value in a discarded revision is not in the result. Only the deepest differing
 * fields are listed (a whole missing object counts once).
 */
export const findDroppedValues = (
    result: Record<string, unknown>,
    discarded: ReadonlyArray<{ rev: string; body: Record<string, unknown> }>,
): DroppedValue[] => {
    if (!discarded.length) return [];
    const rows = buildConflictMatrix([result, ...discarded.map((revision) => revision.body)]);
    const dropped: DroppedValue[] = [];
    // rows inside an object that is already listed as dropped
    const covered = new Set<string>();
    for (const row of rows) {
        if (row.parentKey !== null && covered.has(row.parentKey)) {
            covered.add(row.key);
            continue;
        }
        const resultCell = row.cells[0]!;
        // an object present in the result is described by its child rows
        if (row.kind === "object" && resultCell.present) continue;
        const revs = discarded
            .filter((_, index) => {
                const cell = row.cells[index + 1]!;
                return cell.present && (!resultCell.present || !jsonEqual(cell.value, resultCell.value));
            })
            .map((revision) => revision.rev);
        if (revs.length) {
            dropped.push({ path: row.path, label: formatPath(row.path), revs });
            covered.add(row.key);
        }
    }
    return dropped;
};

/**
 * Builds and checks the plan for one document.
 * - merge: write `merged` on top of `baseRev` (skipped when equal to the base body), discard
 *   every other live leaf;
 * - delete: discard every live leaf, so the document ends up deleted.
 */
export const buildResolutionPlan = (input: {
    snapshot: ConflictDocSnapshot;
    mode: ResolutionMode;
    baseRev: string;
    merged: Record<string, unknown> | null;
    side?: ConflictSide;
}): PlanBuild => {
    const { snapshot, mode } = input;
    const live = liveRevisions(snapshot);
    const warnings: ResolutionWarning[] = [];
    if (live.length < 2) {
        return { ok: false, error: "This document has no conflicts left.", warnings, droppedValues: [] };
    }
    const base = live.find((revision) => revision.rev === input.baseRev);
    if (!base) {
        return { ok: false, error: "The chosen base revision is not a live leaf of this document any more.", warnings, droppedValues: [] };
    }
    if (mode === "merge" && base.missing) {
        return { ok: false, error: "The base revision could not be read. Reload the document.", warnings, droppedValues: [] };
    }
    const merged = mode === "merge" ? input.merged : null;
    if (mode === "merge" && !merged) {
        return { ok: false, error: "The merged result is not valid.", warnings, droppedValues: [] };
    }

    // non-winning leaves first, the winner last: the winner never flips to a leaf we are about to delete
    const others = live.filter((revision) => mode === "delete" || revision.rev !== base.rev);
    const discard = [
        ...others.filter((revision) => revision.role !== "winner").map((revision) => revision.rev),
        ...others.filter((revision) => revision.role === "winner").map((revision) => revision.rev),
    ];

    const write = mode === "merge" && merged && !jsonEqual(merged, base.body) ? { body: cloneJson(merged) } : null;

    const plan: ResolutionPlan = {
        docId: snapshot.id,
        mode,
        baseRev: base.rev,
        expectedLeaves: live.map((revision) => revision.rev),
        write,
        discard,
    };

    const discardedRevisions = live.filter((revision) => discard.includes(revision.rev));
    const droppedValues =
        mode === "merge" && merged ? findDroppedValues(merged, discardedRevisions.filter((revision) => !revision.missing)) : [];

    if (mode === "delete") {
        warnings.push({
            code: "delete-document",
            level: "danger",
            title: "The document will be deleted",
            detail: `All ${live.length} live revisions are discarded; the document disappears from this database (and from any database it replicates to).`,
        });
    }
    if (droppedValues.length) {
        warnings.push({
            code: "dropped-values",
            level: "warning",
            title: `${droppedValues.length} value${droppedValues.length === 1 ? "" : "s"} only exist${droppedValues.length === 1 ? "s" : ""} in revisions you discard`,
            detail: "They are kept in the backup, not in the document.",
        });
    }
    if (live.some((revision) => revision.missing)) {
        warnings.push({
            code: "base-missing",
            level: "warning",
            title: "Some revisions could not be read",
            detail: "Their content is unknown and cannot be part of the backup. Reload the document to read them again.",
        });
    }
    const attachments = summarizeAttachments(live.map((revision) => revision.attachments));
    if (attachments.differs && mode === "merge") {
        warnings.push({
            code: "attachments-differ",
            level: "warning",
            title: "Attachments differ between revisions",
            detail: `The result keeps the attachments of ${base.role === "winner" ? "the winning revision" : `revision ${base.generation}`}; attachments only on discarded revisions are dropped from the document.`,
        });
    }
    if (mode === "merge" && base.role !== "winner") {
        warnings.push({
            code: "base-not-winner",
            level: "info",
            title: "The current winner is discarded",
            detail: "The result is written on top of a non-winning revision, which becomes the winner.",
        });
    }
    if (snapshot.id.startsWith("_design/")) {
        warnings.push({
            code: "design-doc",
            level: "warning",
            title: "This is a design document",
            detail: "Changing it can rebuild views and change validation for the whole database.",
        });
    }
    if ((input.side ?? snapshot.side) === "remote") {
        warnings.push({ code: "remote-write", level: "info", title: "This writes to the remote server" });
    }

    return { ok: true, plan, warnings, droppedValues };
};

/**
 * The document sent with `PUT`: the merged body on top of the base revision, keeping the
 * base revision's attachments as stubs (CouchDB keeps their content).
 */
export const buildWriteDocument = (
    docId: string,
    baseRev: string,
    body: Record<string, unknown>,
    baseAttachments: unknown,
): Record<string, unknown> => {
    const doc: Record<string, unknown> = { ...stripCouchMeta(body), _id: docId, _rev: baseRev };
    if (isPlainObject(baseAttachments) && Object.keys(baseAttachments).length) {
        const stubs: Record<string, unknown> = {};
        for (const [name, raw] of Object.entries(baseAttachments)) {
            if (!isPlainObject(raw)) continue;
            stubs[name] = {
                ...(typeof raw.content_type === "string" ? { content_type: raw.content_type } : {}),
                ...(typeof raw.digest === "string" ? { digest: raw.digest } : {}),
                ...(typeof raw.length === "number" ? { length: raw.length } : {}),
                ...(typeof raw.revpos === "number" ? { revpos: raw.revpos } : {}),
                stub: true,
            };
        }
        doc._attachments = stubs;
    }
    return doc;
};

/** Plan sent to the server, checked again there (the client is not trusted). */
export const readResolutionPlan = (value: unknown, docId: string): ResolutionPlan | null => {
    if (!isPlainObject(value)) return null;
    const mode = value.mode === "delete" ? "delete" : value.mode === "merge" ? "merge" : null;
    if (!mode || !isValidRev(value.baseRev)) return null;
    const expectedLeaves = readRevList(value.expectedLeaves, { allowEmpty: false });
    const discard = readRevList(value.discard, { allowEmpty: false });
    if (!expectedLeaves || !discard || expectedLeaves.length < 2) return null;
    // only live leaves the user saw can be discarded, and never the base in merge mode
    if (!discard.every((rev) => expectedLeaves.includes(rev))) return null;
    if (!expectedLeaves.includes(value.baseRev)) return null;
    if (mode === "merge" && discard.includes(value.baseRev)) return null;
    let write: ResolutionPlan["write"] = null;
    if (value.write !== null && value.write !== undefined) {
        if (mode === "delete" || !isPlainObject(value.write) || !isPlainObject(value.write.body)) return null;
        const body = value.write.body;
        if (Object.keys(body).some((key) => key.startsWith("_"))) return null;
        write = { body };
    }
    return { docId, mode, baseRev: value.baseRev, expectedLeaves, write, discard };
};

/** Same leaves, in any order. */
export const sameLeafSet = (a: readonly string[], b: readonly string[]): boolean => {
    const left = new Set(a);
    const right = new Set(b);
    return left.size === right.size && [...left].every((rev) => right.has(rev));
};

// == outcomes ==

export interface DiscardResult {
    rev: string;
    ok: boolean;
    /** The deletion revision (the new tombstone leaf) on success. */
    tombstoneRev?: string;
    /** The leaf was already gone (someone else removed it): counts as done. */
    alreadyGone?: boolean;
    status?: number;
    reason?: string;
}

export type ResolutionStatus = "resolved" | "partial" | "stale" | "write-conflict" | "failed";

export interface ResolutionResult {
    status: ResolutionStatus;
    docId: string;
    /** The revision written by step 1 (null when nothing was written). */
    wroteRev: string | null;
    discarded: DiscardResult[];
    /** Live non-winning leaves left after the run (from a fresh read). */
    remaining: string[];
    /** Winner after the run (null when the document is now deleted or unknown). */
    winnerRev: string | null;
    /** The leaves CouchDB reports now, for the stale / write-conflict recovery. */
    currentLeaves?: string[];
    message: string;
}

/** Turns the step results into one outcome with a readable message. */
export const summarizeResolution = (input: {
    plan: ResolutionPlan;
    wroteRev: string | null;
    discarded: DiscardResult[];
    after: { exists: boolean; winnerRev: string | null; conflicts: string[] } | null;
}): ResolutionResult => {
    const { plan, discarded, after } = input;
    const failed = discarded.filter((entry) => !entry.ok);
    const remaining = after?.conflicts ?? failed.map((entry) => entry.rev);
    const base = {
        docId: plan.docId,
        wroteRev: input.wroteRev,
        discarded,
        remaining,
        winnerRev: after?.exists ? after.winnerRev : null,
    };
    const done = discarded.filter((entry) => entry.ok).length;
    if (!failed.length && remaining.length === 0) {
        return {
            ...base,
            status: "resolved",
            message:
                plan.mode === "delete"
                    ? `Deleted: ${done} revision${done === 1 ? "" : "s"} discarded.`
                    : `Resolved: ${input.wroteRev ? "merged result written, " : ""}${done} revision${done === 1 ? "" : "s"} discarded.`,
        };
    }
    const unknown = remaining.filter((rev) => !plan.expectedLeaves.includes(rev));
    const parts: string[] = [];
    if (failed.length) parts.push(`${failed.length} of ${discarded.length} revision${discarded.length === 1 ? "" : "s"} could not be discarded`);
    if (unknown.length) parts.push(`${unknown.length} new conflicting revision${unknown.length === 1 ? "" : "s"} appeared meanwhile`);
    if (!parts.length) parts.push(`${remaining.length} conflicting revision${remaining.length === 1 ? " is" : "s are"} still there`);
    return { ...base, status: "partial", message: `${parts.join("; ")}.` };
};

/** Revisions worth retrying: failed discards that are still conflicting leaves (or unknown). */
export const retryableRevs = (result: ResolutionResult): string[] => {
    const failed = result.discarded.filter((entry) => !entry.ok).map((entry) => entry.rev);
    return failed.filter((rev) => result.remaining.includes(rev) || result.winnerRev === rev);
};

// == bulk "keep the winner" ==

export interface BulkKeepWinnerItem {
    id: string;
    winnerRev: string;
    discardRevs: string[];
}

/**
 * Groups deletions into `_bulk_docs` rounds with at most one entry per doc id each, so no
 * request carries two edits of the same document.
 */
export const buildBulkDeleteRounds = (
    items: ReadonlyArray<{ id: string; discardRevs: readonly string[] }>,
): Array<Array<{ _id: string; _rev: string; _deleted: true }>> => {
    const rounds: Array<Array<{ _id: string; _rev: string; _deleted: true }>> = [];
    for (const item of items) {
        item.discardRevs.forEach((rev, index) => {
            (rounds[index] ??= []).push({ _id: item.id, _rev: rev, _deleted: true });
        });
    }
    return rounds;
};

export type BulkItemStatus = "resolved" | "partial" | "stale" | "failed";

export interface BulkItemResult {
    id: string;
    status: BulkItemStatus;
    discarded: DiscardResult[];
    remaining: string[];
    message: string;
}

/** Reads one `_bulk_docs` answer entry. */
export const readBulkEntry = (rev: string, entry: unknown): DiscardResult => {
    const value = entry as { ok?: boolean; rev?: string; error?: string; reason?: string } | null;
    if (value && !value.error && (value.ok || typeof value.rev === "string")) {
        return { rev, ok: true, tombstoneRev: value.rev };
    }
    const error = value?.error ?? "unknown_error";
    if (error === "not_found") return { rev, ok: true, alreadyGone: true, reason: value?.reason };
    return { rev, ok: false, status: error === "conflict" ? 409 : error === "forbidden" ? 403 : error === "unauthorized" ? 401 : 500, reason: value?.reason || error };
};

/** Readable totals of a bulk run (for the summary). */
export const summarizeBulk = (results: readonly BulkItemResult[]) => {
    const totals = { resolved: 0, partial: 0, stale: 0, failed: 0, discarded: 0 };
    for (const result of results) {
        totals[result.status] += 1;
        totals.discarded += result.discarded.filter((entry) => entry.ok && !entry.alreadyGone).length;
    }
    return totals;
};

// == backups ==

export interface ConflictBackupDoc {
    id: string;
    winnerRev: string;
    /** The revisions this backup protects, as CouchDB returned them (bodies included). */
    revisions: Array<Record<string, unknown>>;
    /** Revisions that could not be read when the backup was made. */
    unreadable?: string[];
}

export interface ConflictBackupFile {
    kind: "couchdb-conflict-backup";
    version: 1;
    dbName: string;
    side: ConflictSide;
    server: string;
    createdAt: string;
    note: string;
    docs: ConflictBackupDoc[];
}

/** JSON backup of revisions before they are discarded. */
export const buildConflictBackup = (input: {
    dbName: string;
    side: ConflictSide;
    server: string;
    docs: ConflictBackupDoc[];
    createdAt?: string;
}): ConflictBackupFile => ({
    kind: "couchdb-conflict-backup",
    version: 1,
    dbName: input.dbName,
    side: input.side,
    server: input.server,
    createdAt: input.createdAt ?? new Date().toISOString(),
    note: "Each entry holds the full JSON of revisions that were (or were about to be) discarded while resolving conflicts. To bring one back, PUT its body (without _rev) on top of the current revision of the document.",
    docs: input.docs,
});

/** Backup of one snapshot: every live leaf (so the winner's state before the merge is kept too). */
export const backupFromSnapshot = (snapshot: ConflictDocSnapshot, server: string): ConflictBackupFile =>
    buildConflictBackup({
        dbName: snapshot.dbName,
        side: snapshot.side,
        server,
        docs: [
            {
                id: snapshot.id,
                winnerRev: snapshot.winner.rev,
                revisions: liveRevisions(snapshot)
                    .filter((revision) => revision.raw)
                    .map((revision) => revision.raw!),
                unreadable: liveRevisions(snapshot)
                    .filter((revision) => !revision.raw)
                    .map((revision) => revision.rev),
            },
        ],
    });

/** `conflicts-rs--content-local-2026-11-17T08-30-00Z.json` */
export const backupFileName = (dbName: string, side: ConflictSide, date = new Date(), docId?: string): string => {
    const stamp = date.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
    const safe = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60);
    return `conflicts-${safe(dbName)}-${side}${docId ? `-${safe(docId)}` : ""}-${stamp}.json`;
};

// == undo ==

export interface RestoreBranch {
    /** The leaf revision that was discarded. */
    originalRev: string;
    /** Its deletion revision (the tombstone the restore writes on top of). */
    tombstoneRev: string;
    /** The body from the backup, used when CouchDB no longer has the old revision (compaction). */
    fallbackBody?: Record<string, unknown>;
}

/** Branches that can be brought back after a resolution (discarded with a known tombstone). */
export const restorableBranches = (result: ResolutionResult, snapshot: ConflictDocSnapshot | null): RestoreBranch[] =>
    result.discarded
        .filter((entry) => entry.ok && !entry.alreadyGone && entry.tombstoneRev)
        .map((entry) => {
            const revision = snapshot ? liveRevisions(snapshot).find((item) => item.rev === entry.rev) : undefined;
            return {
                originalRev: entry.rev,
                tombstoneRev: entry.tombstoneRev!,
                ...(revision && !revision.missing ? { fallbackBody: revision.body } : {}),
            };
        });

/** Reads `[{ originalRev, tombstoneRev, fallbackBody? }]` from a request. */
export const readRestoreBranches = (value: unknown): RestoreBranch[] | null => {
    if (!Array.isArray(value) || !value.length || value.length > 50) return null;
    const branches: RestoreBranch[] = [];
    for (const entry of value) {
        if (!isPlainObject(entry) || !isValidRev(entry.originalRev) || !isValidRev(entry.tombstoneRev)) return null;
        const fallback = isPlainObject(entry.fallbackBody) ? stripCouchMeta(entry.fallbackBody) : undefined;
        branches.push({ originalRev: entry.originalRev, tombstoneRev: entry.tombstoneRev, ...(fallback ? { fallbackBody: fallback } : {}) });
    }
    return branches;
};
