<script setup lang="ts">
/**
 * The merged result of one conflicted document and the resolve workflow:
 * - edit: quick choices (keep winner / keep another branch / reset), "write result" vs
 *   "delete the document", and the JSON editor with live validation;
 * - confirm: exactly what will be written and discarded, warnings, values that would only
 *   survive in the backup, backup download, destructive confirm;
 * - resolving / outcome: progress, then partial / stale / conflict / failure recovery.
 * Presentational: the resolver owns the state and the requests.
 */
import { shortRev } from "#database/utils/conflict-diff";
import type {
    ConflictRevision,
    MergedJsonCheck,
    PlanBuild,
    ResolutionMode,
    ResolutionResult,
} from "#database/utils/conflict-resolution";

export type MergePhase = "edit" | "confirm" | "resolving" | "outcome";

// props
const props = defineProps<{
    docId: string;
    revisions: ConflictRevision[];
    baseRev: string;
    text: string;
    check: MergedJsonCheck;
    mode: ResolutionMode;
    phase: MergePhase;
    build: PlanBuild | null;
    outcome: ResolutionResult | null;
    /** A request failed (network / server), state unknown. */
    requestError: string | null;
    serverLabel: string;
    pickedCount: number;
    edited: boolean;
    backupSaved: boolean;
    /** A draft kept from before a reload, offered back. */
    keptDraft: boolean;
    retrying: boolean;
    /** Failed discards can be retried (the doc state allows a follow-up plan). */
    canRetry: boolean;
}>();

const emit = defineEmits<{
    (event: "update:text", value: string): void;
    (event: "update:mode", value: ResolutionMode): void;
    (event: "keep", index: number): void;
    (event: "reset"): void;
    (event: "format"): void;
    (event: "review"): void;
    (event: "back"): void;
    (event: "confirm"): void;
    (event: "backup"): void;
    (event: "retry"): void;
    (event: "reload"): void;
    (event: "reapply-draft"): void;
    (event: "discard-draft"): void;
}>();

// local data
const gutterRef = ref<HTMLElement | null>(null);
const confirmTitleRef = ref<HTMLElement | null>(null);
const outcomeTitleRef = ref<HTMLElement | null>(null);
const textareaId = useId();
const errorId = useId();

// computed
const base = computed(() => props.revisions.find((revision) => revision.rev === props.baseRev) ?? props.revisions[0]);
const baseIndex = computed(() => Math.max(0, props.revisions.findIndex((revision) => revision.rev === props.baseRev)));
const roleLabel = (index: number) => (index === 0 ? "winner" : props.revisions.length > 2 ? `branch ${index}` : "other branch");
const lineCount = computed(() => Math.max(1, props.text.split("\n").length));
const plan = computed(() => props.build?.plan ?? null);
const discardRevisions = computed(() =>
    (plan.value?.discard ?? []).map((rev) => {
        const index = props.revisions.findIndex((revision) => revision.rev === rev);
        return { rev, index, label: roleLabel(index) };
    }),
);
const canReview = computed(() => props.mode === "delete" || props.check.ok);
const confirmLabel = computed(() => {
    const count = discardRevisions.value.length;
    if (props.mode === "delete") return `Delete document (${count} revision${count === 1 ? "" : "s"})`;
    return `${plan.value?.write ? "Write result & discard" : "Discard"} ${count} revision${count === 1 ? "" : "s"}`;
});
const failedDiscards = computed(() => props.outcome?.discarded.filter((entry) => !entry.ok) ?? []);
const okDiscards = computed(() => props.outcome?.discarded.filter((entry) => entry.ok) ?? []);
const outcomeTone = computed(() => {
    switch (props.outcome?.status) {
        case "partial":
            return "warn";
        case "stale":
        case "write-conflict":
            return "info";
        case "resolved":
            return "good";
        default:
            return "bad";
    }
});
const outcomeTitle = computed(() => {
    if (props.requestError) return "The request did not complete";
    switch (props.outcome?.status) {
        case "partial":
            return "Partly resolved";
        case "stale":
            return "The document changed meanwhile";
        case "write-conflict":
            return "Someone wrote to this document";
        case "failed":
            return "CouchDB refused the change";
        case "resolved":
            return "Resolved";
        default:
            return "";
    }
});

// watchers
watch(
    () => props.phase,
    (phase) => {
        nextTick(() => {
            if (phase === "confirm") confirmTitleRef.value?.focus();
            if (phase === "outcome") outcomeTitleRef.value?.focus();
        });
    },
);

// local page api
const syncGutter = (event: Event) => {
    if (gutterRef.value) gutterRef.value.scrollTop = (event.target as HTMLTextAreaElement).scrollTop;
};
</script>

<template>
    <section class="cm" aria-label="Merged result">
        <header class="cm-head">
            <div>
                <p class="cm-kicker">Result</p>
                <p class="cm-base" :class="`cc-tone-${baseIndex % 5}`">
                    <span class="cm-dot" aria-hidden="true" />
                    <template v-if="mode === 'delete'">Document will be deleted</template>
                    <template v-else>
                        on <code>{{ shortRev(baseRev) }}</code> ({{ roleLabel(baseIndex) }})
                    </template>
                </p>
            </div>
            <p v-if="mode === 'merge' && phase === 'edit'" class="cm-stats">
                <span v-if="pickedCount">{{ pickedCount }} picked</span>
                <span v-if="edited" class="cm-stats__edited">edited</span>
            </p>
        </header>

        <!-- EDIT -->
        <div v-if="phase === 'edit'" class="cm-body">
            <div v-if="keptDraft" class="cm-note cm-note--info" role="status">
                <span>Your result from before the reload is kept.</span>
                <span class="cm-note__actions">
                    <button type="button" class="cm-link" @click="emit('reapply-draft')">Reapply it</button>
                    <button type="button" class="cm-link cm-link--muted" @click="emit('discard-draft')">Dismiss</button>
                </span>
            </div>

            <div class="cm-quick" role="group" aria-label="Quick choices">
                <button
                    v-for="(revision, index) in revisions"
                    :key="revision.rev"
                    type="button"
                    class="cm-chip"
                    :class="`cc-tone-${index % 5}`"
                    :disabled="revision.missing"
                    :title="`Result = this revision as it is; it is kept and every other branch is discarded`"
                    @click="emit('keep', index)"
                >
                    <span class="cm-dot" aria-hidden="true" />
                    Keep {{ roleLabel(index) }}
                    <code>{{ shortRev(revision.rev) }}</code>
                </button>
                <button type="button" class="cm-chip cm-chip--ghost" :disabled="!pickedCount && !edited" @click="emit('reset')">Reset</button>
            </div>

            <fieldset class="cm-mode">
                <legend class="cm-sr">What to do</legend>
                <label :class="{ 'is-on': mode === 'merge' }">
                    <input type="radio" name="cm-mode" value="merge" :checked="mode === 'merge'" @change="emit('update:mode', 'merge')" />
                    <span>
                        <strong>Write this result</strong>
                        <small>Kept as the only live revision.</small>
                    </span>
                </label>
                <label :class="{ 'is-on': mode === 'delete', 'is-danger': mode === 'delete' }">
                    <input type="radio" name="cm-mode" value="delete" :checked="mode === 'delete'" @change="emit('update:mode', 'delete')" />
                    <span>
                        <strong>Delete the document</strong>
                        <small>Discard every branch.</small>
                    </span>
                </label>
            </fieldset>

            <div v-if="mode === 'merge'" class="cm-editor" :class="{ 'is-invalid': !check.ok }">
                <div class="cm-editor__bar">
                    <label :for="textareaId">JSON</label>
                    <button type="button" class="cm-link" :disabled="!check.ok" @click="emit('format')">Format</button>
                </div>
                <div class="cm-editor__frame">
                    <div ref="gutterRef" class="cm-gutter" aria-hidden="true">
                        <span v-for="line in lineCount" :key="line" :class="{ 'is-error': !check.ok && check.line === line }">{{ line }}</span>
                    </div>
                    <textarea
                        :id="textareaId"
                        :value="text"
                        class="cm-textarea"
                        spellcheck="false"
                        autocapitalize="off"
                        autocomplete="off"
                        wrap="off"
                        :aria-invalid="!check.ok"
                        :aria-describedby="errorId"
                        @input="emit('update:text', ($event.target as HTMLTextAreaElement).value)"
                        @scroll="syncGutter"
                    />
                </div>
                <p :id="errorId" class="cm-check" :class="check.ok ? 'is-ok' : 'is-error'" aria-live="polite">
                    <template v-if="check.ok">Valid JSON · {{ Object.keys(check.value ?? {}).length }} top-level fields</template>
                    <template v-else>
                        {{ check.error }}<template v-if="check.line"> (line {{ check.line }}<template v-if="check.column">, column {{ check.column }}</template>)</template>
                    </template>
                </p>
                <ul v-if="check.warnings.length" class="cm-warnlist">
                    <li v-for="warning in check.warnings" :key="warning">{{ warning }}</li>
                </ul>
            </div>
            <p v-else class="cm-note cm-note--danger">
                Every live revision of <code>{{ docId }}</code> gets a deletion revision. The document disappears here and from any database it replicates to. A backup is offered in the next step.
            </p>

            <div class="cm-foot">
                <span class="cm-hint"><kbd>⌘</kbd><kbd>↵</kbd> review</span>
                <button type="button" class="cm-btn cm-btn--primary" :class="{ 'cm-btn--danger': mode === 'delete' }" :disabled="!canReview" aria-keyshortcuts="Meta+Enter Control+Enter" @click="emit('review')">
                    Review &amp; resolve
                </button>
            </div>
        </div>

        <!-- CONFIRM / RESOLVING -->
        <div v-else-if="phase === 'confirm' || phase === 'resolving'" class="cm-body cm-confirm">
            <h3 ref="confirmTitleRef" class="cm-title" tabindex="-1">
                {{ mode === "delete" ? "Delete" : "Resolve" }} <code>{{ docId }}</code>?
            </h3>
            <p v-if="build && !build.ok" class="cm-note cm-note--danger" role="alert">{{ build.error }}</p>
            <template v-else-if="plan">
                <ol class="cm-steps">
                    <li v-if="mode === 'merge'">
                        <span class="cm-steps__n">1</span>
                        <span v-if="plan.write">
                            Write the result as revision <strong>{{ (base?.generation ?? 0) + 1 }}</strong> on top of
                            <code>{{ shortRev(plan.baseRev) }}</code> ({{ roleLabel(baseIndex) }}), keeping its attachments.
                        </span>
                        <span v-else>Keep <code>{{ shortRev(plan.baseRev) }}</code> ({{ roleLabel(baseIndex) }}) as it is; no new revision.</span>
                    </li>
                    <li>
                        <span class="cm-steps__n">{{ mode === "merge" ? 2 : 1 }}</span>
                        <span>
                            Discard {{ discardRevisions.length }} revision{{ discardRevisions.length === 1 ? "" : "s" }}:
                            <span class="cm-revchips">
                                <code v-for="entry in discardRevisions" :key="entry.rev" class="cm-revchip" :class="`cc-tone-${Math.max(0, entry.index) % 5}`" :title="entry.rev">
                                    <span class="cm-dot" aria-hidden="true" />{{ shortRev(entry.rev) }}
                                </code>
                            </span>
                        </span>
                    </li>
                    <li>
                        <span class="cm-steps__n">{{ mode === "merge" ? 3 : 2 }}</span>
                        <span>Read the document again to confirm <code>_conflicts</code> is empty.</span>
                    </li>
                </ol>

                <ul v-if="build?.warnings.length" class="cm-warnings">
                    <li v-for="warning in build.warnings" :key="warning.code" :class="`is-${warning.level}`">
                        <strong>{{ warning.code === "remote-write" ? `This writes to ${serverLabel}` : warning.title }}</strong>
                        <span v-if="warning.detail">{{ warning.detail }}</span>
                        <ul v-if="warning.code === 'dropped-values'" class="cm-dropped">
                            <li v-for="entry in build.droppedValues.slice(0, 12)" :key="entry.label">
                                <code>{{ entry.label }}</code>
                                <span>from {{ entry.revs.map(shortRev).join(", ") }}</span>
                            </li>
                            <li v-if="build.droppedValues.length > 12" class="cm-dropped__more">and {{ build.droppedValues.length - 12 }} more</li>
                        </ul>
                    </li>
                </ul>

                <div class="cm-backup" :class="{ 'is-saved': backupSaved }">
                    <div>
                        <strong>{{ backupSaved ? "Backup downloaded" : "Backup first?" }}</strong>
                        <span>All {{ revisions.length }} live revisions as they are now, as JSON.</span>
                    </div>
                    <button type="button" class="cm-btn" @click="emit('backup')">
                        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>
                        {{ backupSaved ? "Again" : "Download" }}
                    </button>
                </div>
            </template>

            <p v-if="requestError" class="cm-note cm-note--danger" role="alert">{{ requestError }}</p>

            <div class="cm-foot">
                <button type="button" class="cm-btn" :disabled="phase === 'resolving'" @click="emit('back')">Back</button>
                <button
                    type="button"
                    class="cm-btn cm-btn--primary cm-btn--danger"
                    :disabled="phase === 'resolving' || !plan"
                    @click="emit('confirm')"
                >
                    <span v-if="phase === 'resolving'" class="cm-spinner" aria-hidden="true" />
                    {{ phase === "resolving" ? "Resolving…" : confirmLabel }}
                </button>
            </div>
        </div>

        <!-- OUTCOME (anything but a clean success; that one moves on to the next doc) -->
        <div v-else class="cm-body cm-outcome" :class="`is-${requestError ? 'bad' : outcomeTone}`">
            <div class="cm-outcome__head">
                <span class="cm-outcome__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path v-if="outcomeTone === 'good'" d="m6.5 12.5 3.5 3.5 7.5-8" /><path v-else d="M12 7v6M12 16.5v.5" /></svg>
                </span>
                <h3 ref="outcomeTitleRef" class="cm-title" tabindex="-1">{{ outcomeTitle }}</h3>
            </div>
            <p class="cm-outcome__msg">{{ requestError || outcome?.message }}</p>

            <template v-if="outcome && !requestError">
                <p v-if="outcome.wroteRev" class="cm-outcome__line">Merged result written as <code>{{ shortRev(outcome.wroteRev) }}</code>.</p>
                <div v-if="outcome.discarded.length" class="cm-ledger">
                    <p v-for="entry in okDiscards" :key="entry.rev" class="cm-ledger__row is-ok">
                        <code>{{ shortRev(entry.rev) }}</code>
                        <span>{{ entry.alreadyGone ? "already gone" : "discarded" }}</span>
                    </p>
                    <p v-for="entry in failedDiscards" :key="entry.rev" class="cm-ledger__row is-fail">
                        <code>{{ shortRev(entry.rev) }}</code>
                        <span>not discarded{{ entry.status ? ` · HTTP ${entry.status}` : "" }}{{ entry.reason ? ` · ${entry.reason}` : "" }}</span>
                    </p>
                </div>
                <p v-if="outcome.remaining.length" class="cm-outcome__line">
                    Still conflicting:
                    <code v-for="rev in outcome.remaining" :key="rev" class="cm-revchip">{{ shortRev(rev) }}</code>
                </p>
                <p v-if="outcome.status === 'stale' || outcome.status === 'write-conflict'" class="cm-outcome__line">
                    Nothing was discarded. Your result stays as a draft: reload, check the new revision, then reapply it.
                </p>
            </template>
            <p v-if="requestError" class="cm-outcome__line">The document may be partly updated. Reload it to see its current state; your result stays as a draft.</p>

            <div class="cm-foot">
                <button type="button" class="cm-btn" @click="emit('backup')">Backup</button>
                <button v-if="outcome?.status === 'failed' && !requestError" type="button" class="cm-btn" @click="emit('back')">Back to editing</button>
                <button v-if="canRetry && !requestError" type="button" class="cm-btn" :disabled="retrying" @click="emit('retry')">
                    <span v-if="retrying" class="cm-spinner" aria-hidden="true" />
                    Retry {{ failedDiscards.length }} discard{{ failedDiscards.length === 1 ? "" : "s" }}
                </button>
                <button type="button" class="cm-btn cm-btn--primary" @click="emit('reload')">Reload document</button>
            </div>
        </div>
    </section>
</template>

<style scoped>
.cm { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.cm-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.cc-tone-0 { --tone: var(--cr-rev-0); --tone-soft: var(--cr-rev-0-soft); }
.cc-tone-1 { --tone: var(--cr-rev-1); --tone-soft: var(--cr-rev-1-soft); }
.cc-tone-2 { --tone: var(--cr-rev-2); --tone-soft: var(--cr-rev-2-soft); }
.cc-tone-3 { --tone: var(--cr-rev-3); --tone-soft: var(--cr-rev-3-soft); }
.cc-tone-4 { --tone: var(--cr-rev-4); --tone-soft: var(--cr-rev-4-soft); }
.cm-dot { display: inline-block; flex: none; width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--tone, var(--cr-muted)); }

.cm-head { display: flex; gap: 0.75rem; align-items: flex-end; justify-content: space-between; padding: 0.9rem 1rem 0.75rem; border-bottom: 1px solid var(--cr-line); }
.cm-kicker { color: var(--cr-pick); font-family: var(--cr-label); font-size: 0.66rem; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; }
.cm-base { display: inline-flex; gap: 0.4rem; align-items: center; margin-top: 0.15rem; color: var(--cr-ink); font-size: 0.82rem; }
.cm-base code { font-family: var(--cr-mono); }
.cm-stats { display: flex; gap: 0.35rem; color: var(--cr-muted); font-size: 0.7rem; }
.cm-stats span { padding: 0 0.4rem; border-radius: 999px; background: var(--cr-sunken); line-height: 1.2rem; }
.cm-stats__edited { background: var(--cr-pick-soft) !important; color: var(--cr-pick); }

.cm-body { display: flex; flex: 1 1 auto; flex-direction: column; gap: 0.75rem; min-height: 0; padding: 0.85rem 1rem 0; overflow-y: auto; scrollbar-width: thin; }
.cm-quick { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.cm-chip { display: inline-flex; gap: 0.35rem; align-items: center; min-height: 1.9rem; padding: 0.2rem 0.6rem; border: 1px solid var(--cr-line-strong); border-radius: 999px; background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.74rem; font-weight: 500; cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
.cm-chip code { color: var(--cr-muted); font-family: var(--cr-mono); font-size: 0.68rem; }
.cm-chip:hover:not(:disabled) { border-color: var(--tone, var(--cr-accent)); background: var(--tone-soft, var(--cr-accent-soft)); }
.cm-chip:disabled { opacity: 0.45; cursor: default; }
.cm-chip:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 2px; }
.cm-chip--ghost { border-style: dashed; color: var(--cr-muted); }

.cm-mode { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4rem; margin: 0; padding: 0; border: 0; }
.cm-mode label { position: relative; display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.5rem 0.6rem; border: 1px solid var(--cr-line); border-radius: var(--cr-radius-sm); cursor: pointer; transition: border-color 140ms ease, background 140ms ease; }
.cm-mode label.is-on { border-color: var(--cr-accent); background: var(--cr-accent-soft); }
.cm-mode label.is-danger { border-color: var(--cr-del); background: var(--cr-del-soft); }
.cm-mode input { margin: 0.2rem 0 0; accent-color: var(--cr-accent); }
.cm-mode label.is-danger input { accent-color: var(--cr-del); }
.cm-mode span { display: grid; gap: 0.05rem; }
.cm-mode strong { font-size: 0.78rem; font-weight: 600; }
.cm-mode small { color: var(--cr-muted); font-size: 0.7rem; }
.cm-mode label:focus-within { outline: 2px solid var(--cr-accent); outline-offset: 1px; }

.cm-editor { display: flex; flex: 1 1 14rem; flex-direction: column; gap: 0.35rem; min-height: 14rem; }
.cm-editor__bar { display: flex; align-items: center; justify-content: space-between; }
.cm-editor__bar label { color: var(--cr-muted); font-family: var(--cr-label); font-size: 0.66rem; letter-spacing: 0.08em; text-transform: uppercase; }
.cm-editor__frame { display: flex; flex: 1 1 auto; min-height: 10rem; overflow: hidden; border: 1px solid var(--cr-line-strong); border-radius: var(--cr-radius-sm); background: var(--cr-code-bg); transition: border-color 140ms ease, box-shadow 140ms ease; }
.cm-editor__frame:focus-within { border-color: var(--cr-accent); box-shadow: 0 0 0 3px var(--cr-accent-soft); }
.cm-editor.is-invalid .cm-editor__frame { border-color: var(--cr-del); box-shadow: 0 0 0 3px var(--cr-del-soft); }
.cm-gutter { flex: none; display: flex; flex-direction: column; min-width: 2.4rem; padding: 0.55rem 0.4rem; overflow: hidden; border-right: 1px solid var(--cr-line); color: var(--cr-faint); font-family: var(--cr-mono); font-size: 0.74rem; line-height: 1.55; text-align: right; user-select: none; }
.cm-gutter span { flex: none; padding-right: 0.15rem; }
.cm-gutter .is-error { border-radius: 3px; background: var(--cr-del); color: #fff; }
.cm-textarea { flex: 1 1 auto; min-width: 0; margin: 0; padding: 0.55rem 0.65rem; border: 0; outline: 0; background: transparent; color: var(--cr-ink); font-family: var(--cr-mono); font-size: 0.74rem; line-height: 1.55; white-space: pre; resize: none; tab-size: 2; }
.cm-check { font-size: 0.72rem; }
.cm-check.is-ok { color: var(--cr-add); }
.cm-check.is-error { color: var(--cr-del); font-weight: 500; }
.cm-warnlist { margin: 0; padding-left: 1rem; color: var(--cr-chg); font-size: 0.72rem; }

.cm-note { display: flex; flex-wrap: wrap; gap: 0.35rem 0.75rem; align-items: center; justify-content: space-between; padding: 0.55rem 0.7rem; border-radius: var(--cr-radius-sm); font-size: 0.76rem; }
.cm-note code { font-family: var(--cr-mono); }
.cm-note--info { background: var(--cr-accent-soft); color: var(--cr-accent-text); }
.cm-note--danger { border: 1px solid color-mix(in srgb, var(--cr-del) 30%, transparent); background: var(--cr-del-soft); color: var(--cr-del); }
.cm-note__actions { display: inline-flex; gap: 0.75rem; }

.cm-foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: flex-end; margin-top: auto; padding: 0.75rem 0 0.9rem; background: linear-gradient(180deg, transparent, var(--cr-surface) 30%); }
.cm-hint { display: inline-flex; gap: 0.2rem; align-items: center; margin-right: auto; color: var(--cr-faint); font-size: 0.7rem; }
.cm-hint kbd { padding: 0 0.25rem; border: 1px solid var(--cr-line-strong); border-radius: 4px; font-family: var(--cr-mono); font-size: 0.66rem; }
.cm-btn { display: inline-flex; gap: 0.4rem; align-items: center; justify-content: center; min-height: 2.25rem; padding: 0.35rem 0.9rem; border: 1px solid var(--cr-line-strong); border-radius: var(--cr-radius-sm); background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.8rem; font-weight: 500; white-space: nowrap; cursor: pointer; transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease, background 140ms ease; }
.cm-btn svg { width: 0.9rem; height: 0.9rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.cm-btn:hover:not(:disabled) { border-color: var(--cr-accent); transform: translateY(-1px); }
.cm-btn:active:not(:disabled) { transform: translateY(0) scale(0.98); }
.cm-btn:disabled { opacity: 0.5; cursor: default; }
.cm-btn:focus-visible, .cm-link:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 2px; }
.cm-btn--primary { border-color: var(--cr-accent); background: var(--cr-accent); color: #fff; }
.cm-btn--primary:hover:not(:disabled) { box-shadow: 0 4px 14px color-mix(in srgb, var(--cr-accent) 30%, transparent); }
.cm-btn--danger { border-color: var(--cr-del); background: var(--cr-del); }
.cm-btn--danger:hover:not(:disabled) { border-color: var(--cr-del); box-shadow: 0 4px 14px color-mix(in srgb, var(--cr-del) 30%, transparent); }
.cm-link { padding: 0; border: 0; background: none; color: var(--cr-accent-text); font: inherit; font-size: 0.74rem; font-weight: 500; cursor: pointer; }
.cm-link:disabled { color: var(--cr-faint); cursor: default; }
.cm-link--muted { color: var(--cr-muted); }
.cm-spinner { width: 0.85rem; height: 0.85rem; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: cm-spin 0.8s linear infinite; }
@keyframes cm-spin { to { transform: rotate(360deg); } }

/* Confirm */
.cm-title { font-size: 1.05rem; font-weight: 650; letter-spacing: -0.01em; line-height: 1.3; overflow-wrap: anywhere; }
.cm-title code { font-family: var(--cr-mono); font-size: 0.9em; font-weight: 500; }
.cm-title:focus { outline: none; }
.cm-steps { display: grid; gap: 0.55rem; margin: 0; padding: 0; list-style: none; font-size: 0.8rem; }
.cm-steps li { display: grid; grid-template-columns: 1.4rem 1fr; gap: 0.5rem; align-items: start; }
.cm-steps code { font-family: var(--cr-mono); }
.cm-steps__n { display: grid; place-items: center; width: 1.4rem; height: 1.4rem; border-radius: 50%; background: var(--cr-sunken); color: var(--cr-muted); font-family: var(--cr-mono); font-size: 0.7rem; font-weight: 600; }
.cm-revchips { display: inline-flex; flex-wrap: wrap; gap: 0.25rem; margin-left: 0.2rem; vertical-align: middle; }
.cm-revchip { display: inline-flex; gap: 0.3rem; align-items: center; padding: 0 0.4rem; border-radius: 999px; background: var(--tone-soft, var(--cr-sunken)); color: var(--cr-ink); font-family: var(--cr-mono); font-size: 0.7rem; line-height: 1.3rem; text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--cr-del) 60%, transparent); }
.cm-warnings { display: grid; gap: 0.4rem; margin: 0; padding: 0; list-style: none; }
.cm-warnings > li { display: grid; gap: 0.15rem; padding: 0.5rem 0.65rem; border-left: 3px solid var(--cr-muted); border-radius: 0 var(--cr-radius-sm) var(--cr-radius-sm) 0; background: var(--cr-sunken); font-size: 0.76rem; }
.cm-warnings > li span { color: var(--cr-muted); }
.cm-warnings > li.is-danger { border-color: var(--cr-del); background: var(--cr-del-soft); }
.cm-warnings > li.is-danger strong { color: var(--cr-del); }
.cm-warnings > li.is-warning { border-color: var(--cr-chg); background: var(--cr-chg-soft); }
.cm-warnings > li.is-warning strong { color: var(--cr-chg); }
.cm-warnings > li.is-info { border-color: var(--cr-accent); }
.cm-dropped { display: grid; gap: 0.15rem; margin: 0.3rem 0 0; padding: 0; list-style: none; }
.cm-dropped li { display: flex; flex-wrap: wrap; gap: 0.15rem 0.5rem; font-size: 0.72rem; }
.cm-dropped code { color: var(--cr-ink); font-family: var(--cr-mono); }
.cm-dropped__more { color: var(--cr-muted); }
.cm-backup { display: flex; gap: 0.75rem; align-items: center; justify-content: space-between; padding: 0.6rem 0.7rem; border: 1px dashed var(--cr-line-strong); border-radius: var(--cr-radius-sm); font-size: 0.76rem; }
.cm-backup > div { display: grid; gap: 0.1rem; }
.cm-backup span { color: var(--cr-muted); }
.cm-backup.is-saved { border-style: solid; border-color: color-mix(in srgb, var(--cr-add) 40%, transparent); background: var(--cr-add-soft); }
.cm-backup.is-saved strong { color: var(--cr-add); }

/* Outcome */
.cm-outcome { --tone: var(--cr-del); --tone-soft: var(--cr-del-soft); }
.cm-outcome.is-warn { --tone: var(--cr-chg); --tone-soft: var(--cr-chg-soft); }
.cm-outcome.is-info { --tone: var(--cr-accent); --tone-soft: var(--cr-accent-soft); }
.cm-outcome.is-good { --tone: var(--cr-add); --tone-soft: var(--cr-add-soft); }
.cm-outcome__head { display: flex; gap: 0.6rem; align-items: center; }
.cm-outcome__icon { display: grid; flex: none; place-items: center; width: 2.2rem; height: 2.2rem; border-radius: 50%; background: var(--tone-soft); color: var(--tone); }
.cm-outcome__icon svg { width: 1.2rem; height: 1.2rem; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.cm-outcome .cm-title { color: var(--tone); }
.cm-outcome__msg { font-size: 0.84rem; }
.cm-outcome__line { color: var(--cr-muted); font-size: 0.78rem; }
.cm-outcome__line code { font-family: var(--cr-mono); color: var(--cr-ink); }
.cm-outcome__line .cm-revchip { margin-left: 0.25rem; text-decoration: none; }
.cm-ledger { display: grid; gap: 0.2rem; padding: 0.5rem 0.65rem; border-radius: var(--cr-radius-sm); background: var(--cr-sunken); font-size: 0.74rem; }
.cm-ledger__row { display: flex; gap: 0.6rem; }
.cm-ledger__row code { font-family: var(--cr-mono); }
.cm-ledger__row.is-ok span { color: var(--cr-add); }
.cm-ledger__row.is-fail span { color: var(--cr-del); }

@media (prefers-reduced-motion: reduce) {
    .cm-chip, .cm-mode label, .cm-btn, .cm-editor__frame { transition: none; }
    .cm-btn:hover:not(:disabled), .cm-btn:active:not(:disabled) { transform: none; }
}
</style>
