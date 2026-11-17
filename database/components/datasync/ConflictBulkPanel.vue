<script setup lang="ts">
/**
 * Bulk "keep the current winner, discard every other branch" for a list of conflicted docs.
 * Steps: review -> backup (read-only, prepared automatically, downloadable) -> explicit
 * confirm -> run in chunks with live progress (resolved docs leave the queue as each chunk
 * lands) -> summary with retry / open-in-resolver for anything not resolved.
 */
import {
    buildConflictBackup,
    backupFileName,
    summarizeBulk,
    type BulkItemResult,
    type ConflictBackupDoc,
    type ConflictListItem,
    type ConflictSide,
} from "#database/utils/conflict-resolution";
import { downloadJsonFile, readConflictApiError, type ConflictApi } from "#database/utils/conflict-api";

const BACKUP_CHUNK = 50;
const RUN_CHUNK = 25;

// props
const props = defineProps<{
    api: ConflictApi;
    dbName: string;
    side: ConflictSide;
    serverLabel: string;
    items: ConflictListItem[];
    /** True when `items` is a filtered subset of the queue. */
    filtered: boolean;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "resolved", ids: string[]): void;
    (event: "open-doc", id: string): void;
    (event: "finished"): void;
}>();

// local data
type Step = "review" | "running" | "done";
const step = ref<Step>("review");
const scope = ref<ConflictListItem[]>([...props.items]);
const backup = reactive({
    loading: false,
    error: null as string | null,
    done: 0,
    docs: [] as ConflictBackupDoc[],
    unreadable: 0,
    saved: false,
});
const skipBackup = ref(false);
const run = reactive({ done: 0, cancelled: false, error: null as string | null });
const results = ref<BulkItemResult[]>([]);
const titleRef = ref<HTMLElement | null>(null);

// computed
const revCount = computed(() => scope.value.reduce((sum, item) => sum + item.conflictRevs.length, 0));
const backupReady = computed(() => !backup.loading && !backup.error && backup.docs.length === scope.value.length);
const canRun = computed(() => backupReady.value && (backup.saved || skipBackup.value) && scope.value.length > 0);
const totals = computed(() => summarizeBulk(results.value));
const leftovers = computed(() => results.value.filter((result) => result.status !== "resolved"));
const progress = computed(() => (scope.value.length ? run.done / scope.value.length : 0));

// lifecycle
onMounted(() => {
    nextTick(() => titleRef.value?.focus());
    void prepareBackup();
});

// local page api
/** Reads every revision that would be discarded (read-only), in chunks. */
const prepareBackup = async () => {
    backup.loading = true;
    backup.error = null;
    backup.done = 0;
    backup.docs = [];
    backup.unreadable = 0;
    try {
        for (let index = 0; index < scope.value.length; index += BACKUP_CHUNK) {
            const chunk = scope.value.slice(index, index + BACKUP_CHUNK);
            const response = await props.api.revisions(
                props.dbName,
                props.side,
                chunk.map((item) => ({ id: item.id, revs: item.conflictRevs })),
            );
            for (const item of chunk) {
                const entries = response.revisions.filter((entry) => entry.id === item.id);
                const unreadable = entries.filter((entry) => !entry.doc).map((entry) => entry.rev);
                backup.unreadable += unreadable.length;
                backup.docs.push({
                    id: item.id,
                    winnerRev: item.winnerRev,
                    revisions: entries.filter((entry) => entry.doc).map((entry) => entry.doc!),
                    ...(unreadable.length ? { unreadable } : {}),
                });
            }
            backup.done = Math.min(scope.value.length, index + chunk.length);
        }
    } catch (error) {
        backup.error = readConflictApiError(error, "Could not read the revisions for the backup.");
    } finally {
        backup.loading = false;
    }
};

const downloadBackup = () => {
    downloadJsonFile(
        backupFileName(props.dbName, props.side),
        buildConflictBackup({ dbName: props.dbName, side: props.side, server: props.serverLabel, docs: backup.docs }),
    );
    backup.saved = true;
};

/** Runs the discard in chunks; each chunk's resolved docs leave the queue at once. */
const start = async (items: ConflictListItem[] = scope.value) => {
    step.value = "running";
    run.done = 0;
    run.cancelled = false;
    run.error = null;
    const previous = new Map(results.value.map((result) => [result.id, result]));
    for (let index = 0; index < items.length; index += RUN_CHUNK) {
        if (run.cancelled) break;
        const chunk = items.slice(index, index + RUN_CHUNK);
        try {
            const response = await props.api.bulkResolve(
                props.dbName,
                props.side,
                chunk.map((item) => ({ id: item.id, winnerRev: item.winnerRev, discardRevs: item.conflictRevs })),
            );
            for (const result of response.results) previous.set(result.id, result);
            const resolved = response.results.filter((result) => result.status === "resolved").map((result) => result.id);
            if (resolved.length) emit("resolved", resolved);
        } catch (error) {
            const message = readConflictApiError(error, "The request failed.");
            run.error = message;
            for (const item of chunk) {
                previous.set(item.id, { id: item.id, status: "failed", discarded: [], remaining: item.conflictRevs, message });
            }
        }
        run.done = Math.min(items.length, index + chunk.length);
        results.value = scope.value.map((item) => previous.get(item.id)).filter((result): result is BulkItemResult => Boolean(result));
    }
    step.value = "done";
    emit("finished");
    nextTick(() => titleRef.value?.focus());
};

/** Runs again for docs that failed or were only partly resolved (the server re-checks them). */
const retryLeftovers = () => {
    const ids = new Set(results.value.filter((result) => result.status === "failed" || result.status === "partial").map((result) => result.id));
    void start(scope.value.filter((item) => ids.has(item.id)));
};

const statusLabel: Record<string, string> = { partial: "partly resolved", stale: "changed meanwhile", failed: "failed", resolved: "resolved" };
</script>

<template>
    <section class="cb" aria-labelledby="cb-title">
        <header class="cb-head">
            <div>
                <p class="cb-kicker">Bulk action · {{ side === "remote" ? serverLabel : "this server" }}</p>
                <h3 id="cb-title" ref="titleRef" class="cb-title" tabindex="-1">
                    <template v-if="step === 'done'">Bulk resolution finished</template>
                    <template v-else>Keep every current winner</template>
                </h3>
            </div>
            <button type="button" class="cb-close" :disabled="step === 'running'" aria-label="Close the bulk action" @click="emit('close')">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
            </button>
        </header>

        <!-- REVIEW -->
        <div v-if="step === 'review'" class="cb-body">
            <p class="cb-lead">
                For each of the <strong>{{ scope.length.toLocaleString("en-US") }}</strong> {{ filtered ? "filtered " : "" }}documents, the revision
                CouchDB currently picks as the winner stays exactly as it is and the
                <strong>{{ revCount.toLocaleString("en-US") }}</strong> other live revision{{ revCount === 1 ? "" : "s" }} {{ revCount === 1 ? "is" : "are" }} discarded.
                Nothing is merged; a document whose winner changes meanwhile is skipped.
            </p>

            <ul class="cb-preview">
                <li v-for="item in scope.slice(0, 6)" :key="item.id">
                    <code>{{ item.id }}</code>
                    <span>−{{ item.conflictRevs.length }}</span>
                </li>
                <li v-if="scope.length > 6" class="cb-preview__more">and {{ (scope.length - 6).toLocaleString("en-US") }} more</li>
            </ul>

            <div class="cb-backup" :class="{ 'is-ready': backupReady, 'is-saved': backup.saved }">
                <div class="cb-backup__text">
                    <strong>
                        <template v-if="backup.loading">Preparing the backup…</template>
                        <template v-else-if="backup.error">The backup could not be prepared</template>
                        <template v-else-if="backup.saved">Backup downloaded</template>
                        <template v-else>Backup ready</template>
                    </strong>
                    <span v-if="backup.error" class="cb-error">{{ backup.error }}</span>
                    <span v-else>
                        Full JSON of every revision that will be discarded ({{ backup.done.toLocaleString("en-US") }} / {{ scope.length.toLocaleString("en-US") }} documents read<template v-if="backup.unreadable">, {{ backup.unreadable }} not readable</template>).
                    </span>
                    <span class="cb-bar" aria-hidden="true"><span :style="{ transform: `scaleX(${scope.length ? backup.done / scope.length : 0})` }" /></span>
                </div>
                <button v-if="backup.error" type="button" class="cb-btn" @click="prepareBackup">Try again</button>
                <button v-else type="button" class="cb-btn" :disabled="!backupReady" @click="downloadBackup">
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7M3 13.5h10" /></svg>
                    {{ backup.saved ? "Download again" : "Download backup" }}
                </button>
            </div>

            <label v-if="backupReady && !backup.saved" class="cb-check">
                <input v-model="skipBackup" type="checkbox" />
                Continue without downloading the backup. The discarded revisions cannot be brought back from here.
            </label>

            <p v-if="side === 'remote'" class="cb-remote">This writes to {{ serverLabel }}.</p>

            <div class="cb-foot">
                <button type="button" class="cb-btn" @click="emit('close')">Cancel</button>
                <button type="button" class="cb-btn cb-btn--danger" :disabled="!canRun" @click="start()">
                    Discard {{ revCount.toLocaleString("en-US") }} revision{{ revCount === 1 ? "" : "s" }} in {{ scope.length.toLocaleString("en-US") }} doc{{ scope.length === 1 ? "" : "s" }}
                </button>
            </div>
        </div>

        <!-- RUNNING -->
        <div v-else-if="step === 'running'" class="cb-body" aria-busy="true">
            <div class="cb-progress" role="progressbar" :aria-valuenow="run.done" aria-valuemin="0" :aria-valuemax="scope.length" aria-label="Documents processed">
                <span :style="{ transform: `scaleX(${progress})` }" />
            </div>
            <p class="cb-count"><strong>{{ run.done.toLocaleString("en-US") }}</strong> of {{ scope.length.toLocaleString("en-US") }} documents processed</p>
            <dl class="cb-tally">
                <div class="is-good"><dt>Resolved</dt><dd>{{ totals.resolved }}</dd></div>
                <div class="is-warn"><dt>Partly</dt><dd>{{ totals.partial }}</dd></div>
                <div><dt>Changed</dt><dd>{{ totals.stale }}</dd></div>
                <div class="is-bad"><dt>Failed</dt><dd>{{ totals.failed }}</dd></div>
            </dl>
            <div class="cb-foot">
                <button type="button" class="cb-btn" :disabled="run.cancelled" @click="run.cancelled = true">
                    {{ run.cancelled ? "Stopping after this batch…" : "Stop" }}
                </button>
            </div>
        </div>

        <!-- DONE -->
        <div v-else class="cb-body">
            <dl class="cb-tally">
                <div class="is-good"><dt>Resolved</dt><dd>{{ totals.resolved }}</dd></div>
                <div class="is-warn"><dt>Partly</dt><dd>{{ totals.partial }}</dd></div>
                <div><dt>Changed</dt><dd>{{ totals.stale }}</dd></div>
                <div class="is-bad"><dt>Failed</dt><dd>{{ totals.failed }}</dd></div>
            </dl>
            <p class="cb-count">
                {{ totals.discarded.toLocaleString("en-US") }} revision{{ totals.discarded === 1 ? "" : "s" }} discarded<template v-if="run.cancelled && run.done < scope.length">; stopped after {{ run.done }} of {{ scope.length }} documents</template>.
            </p>
            <p v-if="run.error" class="cb-error" role="alert">{{ run.error }}</p>

            <ul v-if="leftovers.length" class="cb-leftovers" aria-label="Documents not resolved">
                <li v-for="result in leftovers" :key="result.id" :class="`is-${result.status}`">
                    <div>
                        <code>{{ result.id }}</code>
                        <span class="cb-leftovers__status">{{ statusLabel[result.status] }}</span>
                        <p>{{ result.message }}</p>
                    </div>
                    <button type="button" class="cb-btn cb-btn--small" @click="emit('open-doc', result.id)">Open</button>
                </li>
            </ul>
            <p v-else-if="totals.resolved" class="cb-allclear">Every document was resolved.</p>

            <div class="cb-foot">
                <button type="button" class="cb-btn" :disabled="!backup.docs.length" @click="downloadBackup">Backup</button>
                <button v-if="totals.failed || totals.partial" type="button" class="cb-btn" @click="retryLeftovers">
                    Retry {{ totals.failed + totals.partial }}
                </button>
                <button type="button" class="cb-btn cb-btn--primary" @click="emit('close')">Done</button>
            </div>
        </div>
    </section>
</template>

<style scoped>
.cb { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.cb-head { display: flex; gap: 1rem; align-items: flex-start; justify-content: space-between; padding: 1.1rem 1.25rem 0.85rem; border-bottom: 1px solid var(--cr-line); }
.cb-kicker { color: var(--cr-del); font-family: var(--cr-label); font-size: 0.66rem; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; }
.cb-title { margin-top: 0.15rem; font-size: 1.2rem; font-weight: 650; letter-spacing: -0.015em; line-height: 1.25; }
.cb-title:focus { outline: none; }
.cb-close { display: grid; flex: none; place-items: center; width: 2.1rem; height: 2.1rem; border: 1px solid var(--cr-line-strong); border-radius: 50%; background: var(--cr-surface); color: var(--cr-muted); cursor: pointer; }
.cb-close svg { width: 0.8rem; height: 0.8rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
.cb-close:hover:not(:disabled) { color: var(--cr-ink); border-color: var(--cr-accent); }
.cb-close:disabled { opacity: 0.4; cursor: default; }
.cb-close:focus-visible, .cb-btn:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 2px; }

.cb-body { display: flex; flex: 1 1 auto; flex-direction: column; gap: 0.9rem; width: min(44rem, 100%); min-height: 0; margin: 0 auto; padding: 1.1rem 1.25rem 0; overflow-y: auto; }
.cb-lead { font-size: 0.88rem; line-height: 1.6; }
.cb-preview { display: grid; gap: 0.1rem; margin: 0; padding: 0.4rem 0.7rem; border-radius: var(--cr-radius-sm); background: var(--cr-sunken); list-style: none; font-size: 0.76rem; }
.cb-preview li { display: flex; gap: 0.75rem; justify-content: space-between; padding: 0.15rem 0; }
.cb-preview code { overflow: hidden; font-family: var(--cr-mono); text-overflow: ellipsis; white-space: nowrap; }
.cb-preview span { color: var(--cr-del); font-family: var(--cr-mono); }
.cb-preview__more { color: var(--cr-muted); }

.cb-backup { display: flex; gap: 1rem; align-items: center; justify-content: space-between; padding: 0.8rem 0.9rem; border: 1px dashed var(--cr-line-strong); border-radius: var(--cr-radius); font-size: 0.78rem; }
.cb-backup.is-saved { border-style: solid; border-color: color-mix(in srgb, var(--cr-add) 40%, transparent); background: var(--cr-add-soft); }
.cb-backup.is-saved strong { color: var(--cr-add); }
.cb-backup__text { display: grid; flex: 1 1 auto; gap: 0.2rem; min-width: 0; }
.cb-backup__text span { color: var(--cr-muted); }
.cb-bar { display: block; height: 3px; margin-top: 0.3rem; overflow: hidden; border-radius: 3px; background: var(--cr-line); }
.cb-bar span, .cb-progress span { display: block; height: 100%; background: var(--cr-accent); transform-origin: left; transition: transform 280ms ease; }
.cb-backup.is-saved .cb-bar span { background: var(--cr-add); }
.cb-check { display: flex; gap: 0.5rem; align-items: flex-start; color: var(--cr-ink); font-size: 0.78rem; cursor: pointer; }
.cb-check input { margin-top: 0.2rem; accent-color: var(--cr-del); }
.cb-remote { color: var(--cr-chg); font-size: 0.78rem; font-weight: 500; }
.cb-error { color: var(--cr-del) !important; font-size: 0.78rem; }

.cb-progress { height: 8px; overflow: hidden; border-radius: 999px; background: var(--cr-sunken); }
.cb-progress span { background: linear-gradient(90deg, var(--cr-accent), var(--cr-add)); }
.cb-count { color: var(--cr-muted); font-size: 0.82rem; }
.cb-count strong { color: var(--cr-ink); font-variant-numeric: tabular-nums; }
.cb-tally { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; overflow: hidden; border: 1px solid var(--cr-line); border-radius: var(--cr-radius); }
.cb-tally div { --tone: var(--cr-ink); display: grid; gap: 0.1rem; padding: 0.7rem 0.85rem; border-right: 1px solid var(--cr-line); }
.cb-tally div:last-child { border-right: 0; }
.cb-tally dt { color: var(--cr-muted); font-family: var(--cr-label); font-size: 0.64rem; letter-spacing: 0.1em; text-transform: uppercase; }
.cb-tally dd { margin: 0; color: var(--tone); font-family: var(--cr-mono); font-size: 1.4rem; font-weight: 500; font-variant-numeric: tabular-nums; }
.cb-tally .is-good { --tone: var(--cr-add); }
.cb-tally .is-warn { --tone: var(--cr-chg); }
.cb-tally .is-bad { --tone: var(--cr-del); }

.cb-leftovers { display: grid; gap: 0.4rem; margin: 0; padding: 0; list-style: none; }
.cb-leftovers li { display: flex; gap: 0.75rem; align-items: center; justify-content: space-between; padding: 0.55rem 0.7rem; border-left: 3px solid var(--cr-muted); border-radius: 0 var(--cr-radius-sm) var(--cr-radius-sm) 0; background: var(--cr-sunken); font-size: 0.76rem; }
.cb-leftovers li.is-failed { border-color: var(--cr-del); }
.cb-leftovers li.is-partial { border-color: var(--cr-chg); }
.cb-leftovers code { font-family: var(--cr-mono); font-weight: 600; }
.cb-leftovers p { color: var(--cr-muted); }
.cb-leftovers__status { margin-left: 0.5rem; color: var(--cr-muted); font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; }
.cb-allclear { color: var(--cr-add); font-weight: 500; }

.cb-foot { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; gap: 0.5rem; justify-content: flex-end; margin-top: auto; padding: 0.85rem 0 1rem; background: linear-gradient(180deg, transparent, var(--cr-surface) 30%); }
.cb-btn { display: inline-flex; gap: 0.4rem; align-items: center; justify-content: center; min-height: 2.25rem; padding: 0.35rem 0.9rem; border: 1px solid var(--cr-line-strong); border-radius: var(--cr-radius-sm); background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.8rem; font-weight: 500; white-space: nowrap; cursor: pointer; transition: border-color 140ms ease, box-shadow 140ms ease; }
.cb-btn svg { width: 0.9rem; height: 0.9rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.cb-btn:hover:not(:disabled) { border-color: var(--cr-accent); }
.cb-btn:disabled { opacity: 0.5; cursor: default; }
.cb-btn--small { min-height: 1.9rem; padding: 0.2rem 0.65rem; font-size: 0.74rem; }
.cb-btn--primary { border-color: var(--cr-accent); background: var(--cr-accent); color: #fff; }
.cb-btn--danger { border-color: var(--cr-del); background: var(--cr-del); color: #fff; }
.cb-btn--danger:hover:not(:disabled) { border-color: var(--cr-del); box-shadow: 0 4px 14px color-mix(in srgb, var(--cr-del) 30%, transparent); }

@media (max-width: 640px) {
    .cb-tally { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cb-tally div:nth-child(2) { border-right: 0; }
    .cb-tally div:nth-child(-n + 2) { border-bottom: 1px solid var(--cr-line); }
    .cb-backup { flex-direction: column; align-items: stretch; }
}
@media (prefers-reduced-motion: reduce) {
    .cb-bar span, .cb-progress span, .cb-btn { transition: none; }
}
</style>
