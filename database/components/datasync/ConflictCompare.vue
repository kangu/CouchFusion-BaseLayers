<script setup lang="ts">
/**
 * Comparison of every live leaf of one conflicted document, three views:
 * - side by side: a field matrix (one column per revision, plus the merged result); click a
 *   cell to take that value into the result, an object cell takes the whole object;
 * - unified: the changes between two chosen revisions, word-level for strings;
 * - raw: the documents as CouchDB returned them, line diff.
 * Also shows revision metadata (generation, where branches forked), attachments and deleted
 * leaves. Emits picks; the resolver owns the result.
 */
import {
    buildConflictMatrix,
    diffJsonValues,
    diffLines,
    diffWords,
    findCommonAncestor,
    flattenDiff,
    formatPath,
    jsonEqual,
    jsonKind,
    prettyJson,
    previewJson,
    revGenerationOf,
    shortRev,
    summarizeAttachments,
    visibleMatrixRows,
    type JsonPath,
    type LineDiffRow,
    type MatrixCell,
    type MatrixRow,
} from "#database/utils/conflict-diff";
import { getAtPath, revisionsMatchingResult, type ConflictRevision } from "#database/utils/conflict-resolution";

export type CompareView = "side" | "unified" | "raw";

// props
const props = defineProps<{
    docId: string;
    /** Live leaves, winner first. */
    revisions: ConflictRevision[];
    deletedLeaves: ConflictRevision[];
    result: Record<string, unknown>;
    baseRev: string;
    view: CompareView;
    differencesOnly: boolean;
    /** Picks are disabled (while resolving or in the confirm step). */
    locked?: boolean;
}>();

const emit = defineEmits<{
    (event: "update:view", value: CompareView): void;
    (event: "update:differencesOnly", value: boolean): void;
    (event: "take", value: { path: JsonPath; index: number }): void;
    (event: "take-all", index: number): void;
    (event: "set-base", rev: string): void;
}>();

// local data
const collapsed = ref(new Set<string>());
const expanded = ref(new Set<string>());
const pairFrom = ref(0);
const pairTo = ref(1);
const openDeleted = ref<string | null>(null);

// computed
const bodies = computed(() => props.revisions.map((revision) => revision.body));
const revCount = computed(() => props.revisions.length);
/** Columns: every revision, then the result (so fields only in the result get a row too). */
const matrix = computed(() => buildConflictMatrix([...bodies.value, props.result]));
const rows = computed(() => visibleMatrixRows(matrix.value, { differencesOnly: props.differencesOnly, collapsed: collapsed.value }));
/** Leaf fields that differ between the revisions themselves. */
const differingFields = computed(
    () => matrix.value.filter((row) => row.kind === "leaf" && !cellsAgree(row.cells.slice(0, revCount.value))).length,
);
const editedFields = computed(
    () => matrix.value.filter((row) => row.kind === "leaf" && revisionsMatchingResult(props.result, row.path, bodies.value).length === 0).length,
);

const winner = computed(() => props.revisions[0]);
const revisionMeta = computed(() =>
    props.revisions.map((revision, index) => {
        const ancestor = index > 0 && winner.value ? findCommonAncestor(revision.ancestry, winner.value.ancestry) : null;
        const forkGeneration = ancestor ? revGenerationOf(ancestor) : null;
        return {
            revision,
            index,
            label: index === 0 ? "Winner" : props.revisions.length > 2 ? `Branch ${index}` : "Other branch",
            forkLabel:
                index === 0
                    ? "chosen by CouchDB"
                    : ancestor
                      ? `forked at gen ${forkGeneration} · ${revision.generation - forkGeneration!} edit${revision.generation - forkGeneration! === 1 ? "" : "s"} since`
                      : revision.ancestry.length
                        ? "no shared history"
                        : "history unknown",
            attachmentCount: Object.keys(revision.attachments).length,
        };
    }),
);

const attachments = computed(() => summarizeAttachments(props.revisions.map((revision) => revision.attachments)));

const fromRevision = computed(() => props.revisions[pairFrom.value] ?? props.revisions[0]);
const toRevision = computed(() => props.revisions[pairTo.value] ?? props.revisions[1] ?? props.revisions[0]);
const unifiedChanges = computed(() =>
    fromRevision.value && toRevision.value ? flattenDiff(diffJsonValues(fromRevision.value.body, toRevision.value.body)) : [],
);

/** Raw JSON without `_revisions` (long and identical noise); line diff paired into rows. */
const rawText = (revision: ConflictRevision | undefined) => {
    if (!revision?.raw) return revision ? "// This revision could not be read." : "";
    const { _revisions: _ignored, ...rest } = revision.raw;
    return prettyJson(rest);
};
const rawRows = computed(() => {
    const lines = diffLines(rawText(fromRevision.value), rawText(toRevision.value));
    const paired: Array<{ left: LineDiffRow | null; right: LineDiffRow | null }> = [];
    let index = 0;
    while (index < lines.length) {
        const line = lines[index]!;
        if (line.op === "equal") {
            paired.push({ left: line, right: line });
            index += 1;
            continue;
        }
        const deletes: LineDiffRow[] = [];
        const inserts: LineDiffRow[] = [];
        while (index < lines.length && lines[index]!.op !== "equal") {
            (lines[index]!.op === "delete" ? deletes : inserts).push(lines[index]!);
            index += 1;
        }
        for (let k = 0; k < Math.max(deletes.length, inserts.length); k += 1) {
            paired.push({ left: deletes[k] ?? null, right: inserts[k] ?? null });
        }
    }
    return paired;
});
const rawChangedLines = computed(() => rawRows.value.filter((row) => row.left !== row.right).length);

const views: Array<{ value: CompareView; label: string; key: string }> = [
    { value: "side", label: "Side by side", key: "1" },
    { value: "unified", label: "Unified", key: "2" },
    { value: "raw", label: "Raw JSON", key: "3" },
];

// watchers
watch(
    () => props.docId,
    () => {
        collapsed.value = new Set();
        expanded.value = new Set();
        pairFrom.value = 0;
        pairTo.value = Math.min(1, props.revisions.length - 1);
        openDeleted.value = null;
    },
);

// local page api
const cellsAgree = (cells: MatrixCell[]) => {
    const first = cells[0];
    return cells.every((cell) => cell.present === first?.present && (!cell.present || jsonEqual(cell.value, first?.value)));
};

const rowDiffers = (row: MatrixRow) => !cellsAgree(row.cells.slice(0, revCount.value));
const matchesFor = (row: MatrixRow) => revisionsMatchingResult(props.result, row.path, bodies.value);

const toggleCollapsed = (key: string) => {
    const next = new Set(collapsed.value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    collapsed.value = next;
};
const toggleExpanded = (key: string) => {
    const next = new Set(expanded.value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    expanded.value = next;
};

const cellText = (cell: MatrixCell | { present: boolean; value?: unknown }, row?: MatrixRow) => {
    if (!cell.present) return "not set";
    if (row?.kind === "object" && cell.value && typeof cell.value === "object") {
        const keys = Object.keys(cell.value as object).length;
        return `{ ${keys} field${keys === 1 ? "" : "s"} }`;
    }
    return previewJson(cell.value, 140);
};
const resultCell = (row: MatrixRow) => getAtPath(props.result, row.path);

/** Word diff of a string cell against the winner's, for expanded rows. */
const wordDiff = (row: MatrixRow, index: number) => {
    const base = row.cells[0];
    const cell = row.cells[index];
    if (index === 0 || !base?.present || !cell?.present || typeof base.value !== "string" || typeof cell.value !== "string") return null;
    return diffWords(base.value, cell.value);
};
const isLong = (cell: MatrixCell) => cell.present && (JSON.stringify(cell.value)?.length ?? 0) > 60;

/** Arrays are picked as a whole: a change inside a list takes the list. */
const pickPath = (path: JsonPath): JsonPath => {
    const index = path.findIndex((segment) => typeof segment === "number");
    return index === -1 ? path : path.slice(0, index);
};

const take = (path: JsonPath, index: number) => {
    if (!props.locked) emit("take", { path, index });
};

const kindLabel: Record<string, string> = { added: "added", removed: "removed", changed: "changed" };
const fmtBytes = (value: number | null) =>
    value == null ? "?" : value < 1024 ? `${value} B` : value < 1048576 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1048576).toFixed(1)} MB`;
</script>

<template>
    <div class="cc">
        <!-- revisions -->
        <ol class="cc-revs" aria-label="Live revisions">
            <li
                v-for="meta in revisionMeta"
                :key="meta.revision.rev"
                class="cc-rev"
                :class="[`cc-tone-${meta.index % 5}`, { 'is-base': meta.revision.rev === baseRev, 'is-missing': meta.revision.missing }]"
            >
                <div class="cc-rev__top">
                    <span class="cc-rev__dot" aria-hidden="true" />
                    <span class="cc-rev__role">{{ meta.label }}</span>
                    <span v-if="meta.revision.rev === baseRev" class="cc-rev__base">base</span>
                </div>
                <p class="cc-rev__id" :title="meta.revision.rev">
                    <span class="cc-rev__gen">{{ meta.revision.generation }}</span>-{{ meta.revision.rev.split("-")[1]?.slice(0, 10) }}
                </p>
                <p class="cc-rev__meta">
                    {{ meta.forkLabel }}<template v-if="meta.attachmentCount"> · {{ meta.attachmentCount }} attachment{{ meta.attachmentCount === 1 ? "" : "s" }}</template>
                </p>
                <p v-if="meta.revision.missing" class="cc-rev__warn">Could not be read</p>
                <div class="cc-rev__actions">
                    <button type="button" class="cc-mini" :disabled="locked || meta.revision.missing" @click="emit('take-all', meta.index)">
                        Take all
                    </button>
                    <button
                        type="button"
                        class="cc-mini"
                        :aria-pressed="meta.revision.rev === baseRev"
                        :disabled="locked || meta.revision.missing"
                        :title="'Write the result on top of this revision (it is kept, the others are discarded)'"
                        @click="emit('set-base', meta.revision.rev)"
                    >
                        {{ meta.revision.rev === baseRev ? "Base ✓" : "Use as base" }}
                    </button>
                </div>
            </li>
        </ol>

        <!-- toolbar -->
        <div class="cc-toolbar">
            <div class="cc-views" role="tablist" aria-label="Comparison view">
                <button
                    v-for="option in views"
                    :key="option.value"
                    type="button"
                    role="tab"
                    class="cc-view"
                    :aria-selected="view === option.value"
                    :aria-keyshortcuts="option.key"
                    @click="emit('update:view', option.value)"
                >
                    {{ option.label }}
                </button>
            </div>
            <p class="cc-summary">
                <strong>{{ differingFields }}</strong> field{{ differingFields === 1 ? "" : "s" }} differ<template v-if="editedFields"> · <span class="cc-edited">{{ editedFields }} edited by hand</span></template>
            </p>
            <label v-if="view === 'side'" class="cc-toggle">
                <input type="checkbox" :checked="differencesOnly" aria-keyshortcuts="d" @change="emit('update:differencesOnly', ($event.target as HTMLInputElement).checked)" />
                <span class="cc-toggle__track" aria-hidden="true" />
                Differences only
            </label>
            <div v-else class="cc-pair">
                <label>
                    <span class="cc-sr">Compare from</span>
                    <select v-model.number="pairFrom">
                        <option v-for="meta in revisionMeta" :key="meta.revision.rev" :value="meta.index">{{ meta.label }} · {{ shortRev(meta.revision.rev) }}</option>
                    </select>
                </label>
                <span aria-hidden="true">→</span>
                <label>
                    <span class="cc-sr">Compare to</span>
                    <select v-model.number="pairTo">
                        <option v-for="meta in revisionMeta" :key="meta.revision.rev" :value="meta.index">{{ meta.label }} · {{ shortRev(meta.revision.rev) }}</option>
                    </select>
                </label>
            </div>
        </div>

        <!-- side by side -->
        <div v-if="view === 'side'" class="cc-scroll" role="tabpanel">
            <table class="cc-matrix" :style="{ '--cc-cols': revCount }">
                <thead>
                    <tr>
                        <th scope="col" class="cc-field-head">Field</th>
                        <th v-for="meta in revisionMeta" :key="meta.revision.rev" scope="col" :class="`cc-tone-${meta.index % 5}`">
                            <span class="cc-colhead"><span class="cc-rev__dot" aria-hidden="true" />{{ meta.label }} <code>{{ shortRev(meta.revision.rev) }}</code></span>
                        </th>
                        <th scope="col" class="cc-result-head">Result</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-if="!rows.length">
                        <td :colspan="revCount + 2" class="cc-none">
                            {{ differencesOnly ? "No field differs: the branches only differ in metadata or attachments." : "This document has no fields." }}
                        </td>
                    </tr>
                    <tr
                        v-for="row in rows"
                        :key="row.key"
                        :class="{ 'is-differs': rowDiffers(row), 'is-object': row.kind === 'object', 'is-expanded': expanded.has(row.key) }"
                    >
                        <th scope="row" class="cc-field" :style="{ '--depth': row.depth }">
                            <span class="cc-field__inner">
                                <button
                                    v-if="row.kind === 'object'"
                                    type="button"
                                    class="cc-twist"
                                    :aria-expanded="!collapsed.has(row.key)"
                                    :aria-label="`${collapsed.has(row.key) ? 'Expand' : 'Collapse'} ${formatPath(row.path)}`"
                                    @click="toggleCollapsed(row.key)"
                                >
                                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.5 7.5 6 4 9.5" /></svg>
                                </button>
                                <button
                                    v-else-if="row.cells.some(isLong)"
                                    type="button"
                                    class="cc-twist"
                                    :aria-expanded="expanded.has(row.key)"
                                    :aria-label="`${expanded.has(row.key) ? 'Shorten' : 'Show full'} values of ${formatPath(row.path)}`"
                                    @click="toggleExpanded(row.key)"
                                >
                                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
                                </button>
                                <span v-else class="cc-twist-gap" />
                                <span class="cc-field__label" :title="formatPath(row.path)">{{ row.label }}</span>
                                <span v-if="row.kind === 'object' && row.differingLeaves" class="cc-field__count">{{ row.differingLeaves }}</span>
                            </span>
                        </th>
                        <td v-for="(cell, index) in row.cells.slice(0, revCount)" :key="index" :class="`cc-tone-${index % 5}`">
                            <button
                                v-if="rowDiffers(row) || !matchesFor(row).length"
                                type="button"
                                class="cc-cell"
                                :class="[`is-${jsonKind(cell)}`, { 'is-picked': matchesFor(row).includes(index) }]"
                                :aria-pressed="matchesFor(row).includes(index)"
                                :aria-label="`Use ${formatPath(row.path)} from ${revisionMeta[index]?.label}: ${cellText(cell, row)}`"
                                :disabled="locked || revisions[index]?.missing"
                                @click="take(row.path, index)"
                            >
                                <template v-if="expanded.has(row.key) && cell.present">
                                    <span v-if="wordDiff(row, index)" class="cc-words">
                                        <span v-for="(segment, segmentIndex) in wordDiff(row, index)" v-show="segment.op !== 'delete'" :key="segmentIndex" :class="`cc-word--${segment.op}`">{{ segment.text }}</span>
                                    </span>
                                    <pre v-else class="cc-pre">{{ prettyJson(cell.value) }}</pre>
                                </template>
                                <span v-else class="cc-cell__text">{{ cellText(cell, row) }}</span>
                                <span class="cc-cell__mark" aria-hidden="true">
                                    <svg v-if="matchesFor(row).includes(index)" viewBox="0 0 12 12"><path d="m2.5 6.3 2.2 2.2 4.8-5" /></svg>
                                    <svg v-else viewBox="0 0 12 12"><path d="M2 6h7.5M6.5 3 9.5 6l-3 3" /></svg>
                                </span>
                            </button>
                            <span v-else class="cc-cell cc-cell--static" :class="`is-${jsonKind(cell)}`">
                                <pre v-if="expanded.has(row.key) && cell.present" class="cc-pre">{{ prettyJson(cell.value) }}</pre>
                                <span v-else class="cc-cell__text">{{ cellText(cell, row) }}</span>
                            </span>
                        </td>
                        <td class="cc-result">
                            <span class="cc-result__value" :class="`is-${jsonKind(resultCell(row))}`">
                                <pre v-if="expanded.has(row.key) && resultCell(row).present" class="cc-pre">{{ prettyJson(resultCell(row).value) }}</pre>
                                <span v-else class="cc-cell__text">{{ cellText(resultCell(row), row) }}</span>
                            </span>
                            <span class="cc-result__src">
                                <template v-if="matchesFor(row).length && matchesFor(row).length < revCount">
                                    <span v-for="index in matchesFor(row)" :key="index" class="cc-src" :class="`cc-tone-${index % 5}`" :title="`Same as ${revisionMeta[index]?.label}`" />
                                </template>
                                <span v-else-if="!matchesFor(row).length" class="cc-src-edited">edited</span>
                            </span>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <!-- unified -->
        <div v-else-if="view === 'unified'" class="cc-scroll cc-unified" role="tabpanel">
            <div class="cc-meta-diff">
                <span>_rev</span>
                <code class="cc-minus">{{ fromRevision?.rev }}</code>
                <code class="cc-plus">{{ toRevision?.rev }}</code>
                <span>generation</span>
                <code class="cc-minus">{{ fromRevision?.generation }}</code>
                <code class="cc-plus">{{ toRevision?.generation }}</code>
            </div>
            <p v-if="pairFrom === pairTo" class="cc-none">Pick two different revisions to compare.</p>
            <p v-else-if="!unifiedChanges.length" class="cc-none">The two revisions have the same fields.</p>
            <ul v-else class="cc-changes">
                <li v-for="change in unifiedChanges" :key="formatPath(change.path)" class="cc-change" :class="`is-${change.kind}`">
                    <div class="cc-change__head">
                        <code class="cc-change__path">{{ formatPath(change.path) }}</code>
                        <span class="cc-badge" :class="`cc-badge--${change.kind}`">{{ kindLabel[change.kind] }}</span>
                        <span class="cc-change__actions">
                            <button type="button" class="cc-mini" :disabled="locked" :title="`Take ${formatPath(pickPath(change.path))} from ${revisionMeta[pairFrom]?.label}`" @click="take(pickPath(change.path), pairFrom)">
                                Use {{ revisionMeta[pairFrom]?.label.toLowerCase() }}
                            </button>
                            <button type="button" class="cc-mini" :disabled="locked" :title="`Take ${formatPath(pickPath(change.path))} from ${revisionMeta[pairTo]?.label}`" @click="take(pickPath(change.path), pairTo)">
                                Use {{ revisionMeta[pairTo]?.label.toLowerCase() }}
                            </button>
                        </span>
                    </div>
                    <template v-if="change.kind === 'changed' && typeof change.before === 'string' && typeof change.after === 'string' && diffWords(change.before, change.after)">
                        <p class="cc-line cc-line--minus"><span aria-hidden="true">−</span><span><span v-for="(segment, index) in diffWords(change.before, change.after)" v-show="segment.op !== 'insert'" :key="index" :class="`cc-word--${segment.op}`">{{ segment.text }}</span></span></p>
                        <p class="cc-line cc-line--plus"><span aria-hidden="true">+</span><span><span v-for="(segment, index) in diffWords(change.before, change.after)" v-show="segment.op !== 'delete'" :key="index" :class="`cc-word--${segment.op}`">{{ segment.text }}</span></span></p>
                    </template>
                    <template v-else>
                        <pre v-if="change.kind !== 'added'" class="cc-line cc-line--minus"><span aria-hidden="true">−</span>{{ prettyJson(change.before) }}</pre>
                        <pre v-if="change.kind !== 'removed'" class="cc-line cc-line--plus"><span aria-hidden="true">+</span>{{ prettyJson(change.after) }}</pre>
                    </template>
                </li>
            </ul>
        </div>

        <!-- raw -->
        <div v-else class="cc-scroll cc-raw" role="tabpanel">
            <p class="cc-raw__note">{{ rawChangedLines }} changed line{{ rawChangedLines === 1 ? "" : "s" }} · <code>_revisions</code> hidden</p>
            <table class="cc-rawtable">
                <tbody>
                    <tr v-for="(row, index) in rawRows" :key="index" :class="{ 'is-change': row.left !== row.right }">
                        <td class="cc-ln">{{ row.left?.beforeLine ?? "" }}</td>
                        <td class="cc-code" :class="{ 'cc-code--minus': row.left && row.left.op === 'delete' }">{{ row.left?.text ?? "" }}</td>
                        <td class="cc-ln">{{ row.right?.afterLine ?? "" }}</td>
                        <td class="cc-code" :class="{ 'cc-code--plus': row.right && row.right.op === 'insert' }">{{ row.right?.text ?? "" }}</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <!-- attachments -->
        <section v-if="attachments.rows.length" class="cc-attach" aria-label="Attachments">
            <h4 class="cc-h4">
                Attachments
                <span v-if="attachments.differs" class="cc-badge cc-badge--changed">differ</span>
                <span v-else class="cc-badge">identical</span>
            </h4>
            <p v-if="attachments.differs" class="cc-attach__warn">
                The result keeps the attachments of the base revision. Attachments only on discarded revisions stay in their backup JSON as stubs (not the file content).
            </p>
            <div class="cc-attach__grid" :style="{ '--cc-cols': revCount }">
                <span class="cc-attach__name cc-attach__label">Name</span>
                <span v-for="meta in revisionMeta" :key="meta.revision.rev" class="cc-attach__label" :class="`cc-tone-${meta.index % 5}`"><span class="cc-rev__dot" aria-hidden="true" />{{ meta.label }}</span>
                <template v-for="row in attachments.rows" :key="row.name">
                    <code class="cc-attach__name">{{ row.name }}</code>
                    <span v-for="(cell, index) in row.cells" :key="index" class="cc-attach__cell" :class="{ 'is-differs': row.status === 'differs' }">
                        <template v-if="cell">{{ cell.contentType ?? "?" }} · {{ fmtBytes(cell.length) }}<small v-if="cell.digest"> {{ cell.digest.slice(0, 12) }}</small></template>
                        <em v-else>none</em>
                    </span>
                </template>
            </div>
        </section>

        <!-- deleted leaves -->
        <section v-if="deletedLeaves.length" class="cc-deleted" aria-label="Deleted branches">
            <h4 class="cc-h4">
                Deleted branches <span class="cc-badge">{{ deletedLeaves.length }}</span>
            </h4>
            <p class="cc-deleted__note">Already resolved earlier (tombstones). They do not count as conflicts and are left alone.</p>
            <ul class="cc-deleted__list">
                <li v-for="leaf in deletedLeaves" :key="leaf.rev">
                    <button type="button" class="cc-deleted__btn" :aria-expanded="openDeleted === leaf.rev" @click="openDeleted = openDeleted === leaf.rev ? null : leaf.rev">
                        <code>{{ shortRev(leaf.rev) }}</code>
                        <span>generation {{ leaf.generation }}{{ leaf.missing ? " · not readable" : "" }}</span>
                    </button>
                    <pre v-if="openDeleted === leaf.rev" class="cc-pre cc-deleted__json">{{ leaf.raw ? prettyJson(leaf.raw) : "Not readable." }}</pre>
                </li>
            </ul>
        </section>
    </div>
</template>

<style scoped>
.cc { display: flex; flex-direction: column; gap: 0.85rem; min-height: 0; }
.cc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* Revision identity colours (winner = accent). */
.cc-tone-0 { --tone: var(--cr-rev-0); --tone-soft: var(--cr-rev-0-soft); }
.cc-tone-1 { --tone: var(--cr-rev-1); --tone-soft: var(--cr-rev-1-soft); }
.cc-tone-2 { --tone: var(--cr-rev-2); --tone-soft: var(--cr-rev-2-soft); }
.cc-tone-3 { --tone: var(--cr-rev-3); --tone-soft: var(--cr-rev-3-soft); }
.cc-tone-4 { --tone: var(--cr-rev-4); --tone-soft: var(--cr-rev-4-soft); }

/* Revision cards */
.cc-revs { display: grid; grid-template-columns: repeat(auto-fill, minmax(13.5rem, 1fr)); gap: 0.6rem; margin: 0; padding: 0; list-style: none; }
.cc-rev { position: relative; display: grid; gap: 0.2rem; padding: 0.7rem 0.8rem 0.75rem; overflow: hidden; border: 1px solid var(--cr-line); border-radius: var(--cr-radius); background: var(--cr-surface); transition: border-color 160ms ease, box-shadow 160ms ease; }
.cc-rev::before { content: ""; position: absolute; inset: 0 0 auto; height: 3px; background: var(--tone); opacity: 0.85; }
.cc-rev.is-base { border-color: color-mix(in srgb, var(--tone) 55%, var(--cr-line)); box-shadow: 0 0 0 3px var(--tone-soft); }
.cc-rev.is-missing { border-style: dashed; }
.cc-rev__top { display: flex; gap: 0.4rem; align-items: center; }
.cc-rev__dot { display: inline-block; flex: none; width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--tone); }
.cc-rev__role { color: var(--cr-ink); font-family: var(--cr-label); font-size: 0.68rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
.cc-rev__base { margin-left: auto; padding: 0 0.4rem; border-radius: 999px; background: var(--tone-soft); color: var(--tone); font-size: 0.65rem; font-weight: 600; }
.cc-rev__id { overflow: hidden; color: var(--cr-muted); font-family: var(--cr-mono); font-size: 0.8rem; text-overflow: ellipsis; white-space: nowrap; }
.cc-rev__gen { color: var(--cr-ink); font-size: 1.05rem; font-weight: 600; }
.cc-rev__meta { color: var(--cr-muted); font-size: 0.72rem; }
.cc-rev__warn { color: var(--cr-del); font-size: 0.72rem; font-weight: 500; }
.cc-rev__actions { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.35rem; }

.cc-mini { display: inline-flex; align-items: center; min-height: 1.75rem; padding: 0.15rem 0.55rem; border: 1px solid var(--cr-line-strong); border-radius: 6px; background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.72rem; font-weight: 500; white-space: nowrap; cursor: pointer; transition: border-color 140ms ease, background 140ms ease, color 140ms ease; }
.cc-mini:hover:not(:disabled) { border-color: var(--tone, var(--cr-accent)); color: var(--tone, var(--cr-accent-text)); }
.cc-mini[aria-pressed="true"] { border-color: transparent; background: var(--tone-soft, var(--cr-accent-soft)); color: var(--tone, var(--cr-accent-text)); }
.cc-mini:disabled { opacity: 0.45; cursor: default; }
.cc-mini:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 2px; }

/* Toolbar */
.cc-toolbar { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; align-items: center; }
.cc-views { display: inline-flex; gap: 2px; padding: 2px; border-radius: 9px; background: var(--cr-sunken); }
.cc-view { min-height: 1.9rem; padding: 0.2rem 0.75rem; border: 0; border-radius: 7px; background: transparent; color: var(--cr-muted); font: inherit; font-size: 0.78rem; font-weight: 500; cursor: pointer; transition: background 140ms ease, color 140ms ease; }
.cc-view[aria-selected="true"] { background: var(--cr-surface); color: var(--cr-ink); box-shadow: 0 1px 2px rgb(15 19 25 / 0.08), 0 0 0 1px var(--cr-line); }
.cc-view:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 1px; }
.cc-summary { color: var(--cr-muted); font-size: 0.8rem; }
.cc-summary strong { color: var(--cr-chg); font-variant-numeric: tabular-nums; }
.cc-edited { color: var(--cr-pick); }
.cc-toggle { display: inline-flex; gap: 0.5rem; align-items: center; margin-left: auto; color: var(--cr-ink); font-size: 0.78rem; cursor: pointer; user-select: none; }
.cc-toggle input { position: absolute; opacity: 0; pointer-events: none; }
.cc-toggle__track { position: relative; width: 1.9rem; height: 1.1rem; border-radius: 999px; background: var(--cr-line-strong); transition: background 160ms ease; }
.cc-toggle__track::after { content: ""; position: absolute; top: 2px; left: 2px; width: calc(1.1rem - 4px); height: calc(1.1rem - 4px); border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 0.2); transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1); }
.cc-toggle input:checked + .cc-toggle__track { background: var(--cr-accent); }
.cc-toggle input:checked + .cc-toggle__track::after { transform: translateX(0.8rem); }
.cc-toggle input:focus-visible + .cc-toggle__track { outline: 2px solid var(--cr-accent); outline-offset: 2px; }
.cc-pair { display: inline-flex; gap: 0.45rem; align-items: center; margin-left: auto; color: var(--cr-muted); }
.cc-pair select { min-height: 1.9rem; padding: 0.15rem 0.45rem; border: 1px solid var(--cr-line-strong); border-radius: 6px; background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.75rem; }

/* Matrix */
.cc-scroll { min-height: 0; overflow: auto; border: 1px solid var(--cr-line); border-radius: var(--cr-radius); background: var(--cr-surface); scrollbar-width: thin; }
.cc-matrix { width: 100%; min-width: calc(11rem + (var(--cc-cols) + 1) * 12rem); border-collapse: separate; border-spacing: 0; table-layout: fixed; }
.cc-matrix thead th { position: sticky; top: 0; z-index: 2; padding: 0.55rem 0.7rem; border-bottom: 1px solid var(--cr-line); background: var(--cr-sunken); color: var(--cr-muted); font-family: var(--cr-label); font-size: 0.66rem; font-weight: 500; letter-spacing: 0.06em; text-align: left; text-transform: uppercase; white-space: nowrap; }
.cc-matrix .cc-field-head { left: 0; z-index: 3; width: 11rem; }
.cc-colhead { display: inline-flex; gap: 0.4rem; align-items: center; }
.cc-colhead code { color: var(--cr-faint); font-family: var(--cr-mono); font-size: 0.68rem; letter-spacing: 0; text-transform: none; }
.cc-result-head { color: var(--cr-pick) !important; }
.cc-matrix tbody td, .cc-matrix tbody th { padding: 0.3rem 0.35rem; border-bottom: 1px solid var(--cr-line); vertical-align: top; }
.cc-matrix tbody tr:last-child > * { border-bottom: 0; }
.cc-field { position: sticky; left: 0; z-index: 1; background: var(--cr-surface); text-align: left; font-weight: 400; }
.cc-field__inner { display: flex; gap: 0.25rem; align-items: center; min-height: 1.9rem; padding-left: calc(var(--depth) * 0.85rem); }
.cc-field__label { overflow: hidden; color: var(--cr-ink); font-family: var(--cr-mono); font-size: 0.78rem; text-overflow: ellipsis; white-space: nowrap; }
tr.is-differs .cc-field__label { font-weight: 600; }
tr:not(.is-differs) .cc-field__label { color: var(--cr-muted); }
.cc-field__count { padding: 0 0.35rem; border-radius: 999px; background: var(--cr-chg-soft); color: var(--cr-chg); font-family: var(--cr-mono); font-size: 0.62rem; line-height: 1.05rem; }
tr.is-differs .cc-field { box-shadow: inset 3px 0 0 var(--cr-chg); }
.cc-twist { display: grid; flex: none; place-items: center; width: 1.25rem; height: 1.25rem; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--cr-muted); cursor: pointer; }
.cc-twist svg { width: 0.7rem; height: 0.7rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; transition: transform 160ms ease; }
.cc-twist[aria-expanded="true"] svg { transform: rotate(90deg); }
.cc-twist:hover { background: var(--cr-sunken); color: var(--cr-ink); }
.cc-twist:focus-visible { outline: 2px solid var(--cr-accent); }
.cc-twist-gap { flex: none; width: 1.25rem; }

.cc-cell { position: relative; display: flex; gap: 0.4rem; align-items: flex-start; width: 100%; min-height: 1.9rem; padding: 0.35rem 1.6rem 0.35rem 0.55rem; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--cr-ink); font-family: var(--cr-mono); font-size: 0.76rem; line-height: 1.45; text-align: left; overflow-wrap: anywhere; }
button.cc-cell { cursor: pointer; transition: background 120ms ease, border-color 120ms ease, transform 120ms ease; }
button.cc-cell:hover:not(:disabled) { border-color: color-mix(in srgb, var(--tone) 45%, transparent); background: var(--tone-soft); }
button.cc-cell:active:not(:disabled) { transform: scale(0.99); }
button.cc-cell:focus-visible { outline: 2px solid var(--tone); outline-offset: 1px; }
button.cc-cell:disabled { cursor: default; }
.cc-cell.is-picked { border-color: color-mix(in srgb, var(--tone) 55%, transparent); background: var(--tone-soft); }
.cc-cell__text { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.cc-cell__mark { position: absolute; top: 0.45rem; right: 0.4rem; display: grid; place-items: center; width: 1rem; height: 1rem; border-radius: 50%; color: var(--tone); opacity: 0; transition: opacity 120ms ease; }
.cc-cell__mark svg { width: 0.7rem; height: 0.7rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.cc-cell.is-picked .cc-cell__mark { opacity: 1; background: var(--tone); color: #fff; }
button.cc-cell:hover .cc-cell__mark, button.cc-cell:focus-visible .cc-cell__mark { opacity: 1; }
.cc-cell.is-absent { color: var(--cr-faint); font-family: inherit; font-style: italic; }
.cc-cell.is-number, .cc-result__value.is-number { color: var(--cr-accent-text); }
.cc-cell.is-boolean, .cc-cell.is-null, .cc-result__value.is-boolean, .cc-result__value.is-null { color: var(--cr-rev-2); }
.cc-cell.is-object, .cc-result__value.is-object { color: var(--cr-muted); }
.cc-pre { margin: 0; max-height: 18rem; overflow: auto; font-family: var(--cr-mono); font-size: 0.74rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.cc-words { white-space: pre-wrap; }
.cc-word--insert { border-radius: 3px; background: var(--cr-add-soft); color: var(--cr-add); box-shadow: 0 0 0 1px color-mix(in srgb, var(--cr-add) 25%, transparent); }
.cc-word--delete { border-radius: 3px; background: var(--cr-del-soft); color: var(--cr-del); text-decoration: line-through; }

.cc-result { background: color-mix(in srgb, var(--cr-pick-soft) 55%, transparent); }
.cc-result__value { display: block; padding: 0.35rem 0.4rem 0.1rem; font-family: var(--cr-mono); font-size: 0.76rem; overflow-wrap: anywhere; }
.cc-result__value.is-absent { color: var(--cr-faint); font-family: inherit; font-style: italic; }
.cc-result__src { display: flex; gap: 0.2rem; align-items: center; min-height: 0.9rem; padding: 0 0.4rem 0.25rem; }
.cc-src { width: 0.45rem; height: 0.45rem; border-radius: 50%; background: var(--tone); }
.cc-src-edited { color: var(--cr-pick); font-size: 0.65rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.cc-none { padding: 1.5rem 1rem; color: var(--cr-muted); font-size: 0.82rem; text-align: center; }

/* Unified */
.cc-unified { padding: 0.75rem; }
.cc-meta-diff { display: grid; grid-template-columns: auto 1fr 1fr; gap: 0.25rem 0.75rem; align-items: center; margin-bottom: 0.75rem; padding: 0.55rem 0.7rem; border-radius: var(--cr-radius-sm); background: var(--cr-sunken); font-size: 0.72rem; }
.cc-meta-diff > span { color: var(--cr-muted); font-family: var(--cr-label); letter-spacing: 0.05em; text-transform: uppercase; }
.cc-meta-diff code { overflow: hidden; font-family: var(--cr-mono); text-overflow: ellipsis; white-space: nowrap; }
.cc-minus { color: var(--cr-del); }
.cc-plus { color: var(--cr-add); }
.cc-changes { display: grid; gap: 0.6rem; margin: 0; padding: 0; list-style: none; }
.cc-change { overflow: hidden; border: 1px solid var(--cr-line); border-radius: var(--cr-radius-sm); }
.cc-change__head { display: flex; flex-wrap: wrap; gap: 0.4rem 0.6rem; align-items: center; padding: 0.4rem 0.55rem; border-bottom: 1px solid var(--cr-line); background: var(--cr-sunken); }
.cc-change__path { font-family: var(--cr-mono); font-size: 0.76rem; font-weight: 600; }
.cc-change__actions { display: flex; gap: 0.3rem; margin-left: auto; }
.cc-line { display: grid; grid-template-columns: 1.2rem 1fr; margin: 0; padding: 0.3rem 0.55rem 0.3rem 0.3rem; font-family: var(--cr-mono); font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.cc-line > span:first-child { color: inherit; text-align: center; opacity: 0.7; }
.cc-line--minus { background: color-mix(in srgb, var(--cr-del-soft) 70%, transparent); color: var(--cr-ink); }
.cc-line--minus > span:first-child { color: var(--cr-del); }
.cc-line--plus { background: color-mix(in srgb, var(--cr-add-soft) 70%, transparent); color: var(--cr-ink); }
.cc-line--plus > span:first-child { color: var(--cr-add); }
pre.cc-line { display: block; padding-left: 0.55rem; }
pre.cc-line > span:first-child { display: inline-block; width: 1rem; }

.cc-badge { display: inline-flex; align-items: center; padding: 0 0.4rem; border-radius: 999px; background: var(--cr-sunken); color: var(--cr-muted); font-family: var(--cr-label); font-size: 0.62rem; font-weight: 500; letter-spacing: 0.06em; line-height: 1.15rem; text-transform: uppercase; }
.cc-badge--added { background: var(--cr-add-soft); color: var(--cr-add); }
.cc-badge--removed { background: var(--cr-del-soft); color: var(--cr-del); }
.cc-badge--changed { background: var(--cr-chg-soft); color: var(--cr-chg); }

/* Raw */
.cc-raw__note { padding: 0.45rem 0.7rem; border-bottom: 1px solid var(--cr-line); color: var(--cr-muted); font-size: 0.72rem; }
.cc-raw__note code { font-family: var(--cr-mono); }
.cc-rawtable { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: var(--cr-mono); font-size: 0.72rem; line-height: 1.55; }
.cc-ln { width: 2.6rem; padding: 0 0.45rem; color: var(--cr-faint); text-align: right; vertical-align: top; user-select: none; }
.cc-code { padding: 0 0.6rem; white-space: pre-wrap; overflow-wrap: anywhere; vertical-align: top; }
.cc-code + .cc-ln { border-left: 1px solid var(--cr-line); }
.cc-code--minus { background: var(--cr-del-soft); color: var(--cr-del); }
.cc-code--plus { background: var(--cr-add-soft); color: var(--cr-add); }

/* Attachments, deleted leaves */
.cc-h4 { display: flex; gap: 0.5rem; align-items: center; margin: 0 0 0.45rem; font-size: 0.82rem; font-weight: 600; }
.cc-attach, .cc-deleted { padding: 0.75rem 0.85rem; border: 1px solid var(--cr-line); border-radius: var(--cr-radius); background: var(--cr-surface); }
.cc-attach__warn { margin-bottom: 0.55rem; color: var(--cr-chg); font-size: 0.76rem; }
.cc-attach__grid { display: grid; grid-template-columns: minmax(8rem, 1fr) repeat(var(--cc-cols), minmax(9rem, 1fr)); gap: 0.3rem 0.75rem; overflow-x: auto; font-size: 0.74rem; }
.cc-attach__label { display: inline-flex; gap: 0.35rem; align-items: center; color: var(--cr-muted); font-family: var(--cr-label); font-size: 0.64rem; letter-spacing: 0.06em; text-transform: uppercase; }
.cc-attach__name { overflow: hidden; font-family: var(--cr-mono); text-overflow: ellipsis; white-space: nowrap; }
.cc-attach__cell small { color: var(--cr-faint); font-family: var(--cr-mono); }
.cc-attach__cell.is-differs { color: var(--cr-chg); }
.cc-attach__cell em { color: var(--cr-faint); }
.cc-deleted__note { margin-bottom: 0.4rem; color: var(--cr-muted); font-size: 0.74rem; }
.cc-deleted__list { display: grid; gap: 0.3rem; margin: 0; padding: 0; list-style: none; }
.cc-deleted__btn { display: flex; gap: 0.6rem; align-items: center; padding: 0.25rem 0.4rem; border: 0; border-radius: 6px; background: transparent; color: var(--cr-ink); font: inherit; font-size: 0.75rem; cursor: pointer; }
.cc-deleted__btn:hover { background: var(--cr-sunken); }
.cc-deleted__btn code { font-family: var(--cr-mono); text-decoration: line-through; text-decoration-color: var(--cr-faint); }
.cc-deleted__btn span { color: var(--cr-muted); }
.cc-deleted__json { margin: 0.25rem 0 0.4rem; padding: 0.5rem; border-radius: 6px; background: var(--cr-sunken); }

@media (prefers-reduced-motion: reduce) {
    .cc-rev, .cc-mini, .cc-view, button.cc-cell, .cc-cell__mark, .cc-twist svg, .cc-toggle__track, .cc-toggle__track::after { transition: none; }
}
</style>
