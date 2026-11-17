<script setup lang="ts">
/**
 * The preflight result inside the replication console: verdict, what changes on the
 * target, issues (blocker / warning / info) and an expandable list of affected docs.
 * Also renders the "scanning" and "request failed" states. Props only.
 */
import type { ReplicationPreviewResponse } from "#database/utils/replication-preview";

const props = defineProps<{
    loading: boolean;
    error: string | null;
    preview: ReplicationPreviewResponse | null;
    direction: "down" | "up";
    remoteLabel: string;
}>();

const emit = defineEmits<{ (event: "retry"): void; (event: "resolve", id: string): void }>();

type ListKey = "newDocs" | "updated" | "deleted" | "conflicts" | "designDocs" | "existingConflicts";
const activeList = ref<ListKey>("newDocs");

const sourceName = computed(() => (props.direction === "down" ? "Remote" : "Local"));
const targetName = computed(() => (props.direction === "down" ? "Local" : "Remote"));
const sourceHost = computed(() => (props.direction === "down" ? props.remoteLabel : "this server"));
const targetHost = computed(() => (props.direction === "down" ? "this server" : props.remoteLabel));

const fmt = (value: number | null | undefined) => (value ?? 0).toLocaleString("en-US");

const tiles = computed(() => {
    const counts = props.preview?.counts;
    if (!counts) return [];
    return [
        { key: "new", label: "New", hint: "copied over", value: counts.newDocs, tone: counts.newDocs ? "signal" : "quiet" },
        { key: "updated", label: "Updated", hint: "clean fast-forward", value: counts.updated, tone: counts.updated ? "signal" : "quiet" },
        { key: "deleted", label: "Deleted", hint: "deletions copied", value: counts.deleted, tone: counts.deleted ? "warn" : "quiet" },
        { key: "conflicts", label: "Forecast conflicts", hint: "diverged on both", value: counts.conflicts, tone: counts.conflicts ? "bad" : "quiet" },
        { key: "same", label: "Unchanged", hint: "already there", value: counts.identical + counts.targetAhead, tone: "quiet" },
        { key: "untouched", label: "Untouched", hint: `only on ${targetName.value.toLowerCase()}`, value: counts.targetOnly, tone: "quiet" },
    ] as const;
});

const lists = computed(() => {
    const docs = props.preview?.docs;
    if (!docs) return [];
    const entries: Array<{ key: ListKey; label: string; total: number }> = [
        { key: "newDocs", label: "New", total: docs.newDocs.total },
        { key: "updated", label: "Updated", total: docs.updated.total },
        { key: "deleted", label: "Deleted", total: docs.deleted.total },
        { key: "conflicts", label: "Forecast conflicts", total: docs.conflicts.total },
        { key: "designDocs", label: "Design docs", total: docs.designDocs.total },
        { key: "existingConflicts", label: "Already conflicted", total: docs.existingConflicts.total },
    ];
    return entries.filter((entry) => entry.total > 0);
});
const affectedTotal = computed(() =>
    lists.value.filter((entry) => entry.key !== "designDocs").reduce((sum, entry) => sum + entry.total, 0),
);

watch(
    lists,
    (next) => {
        if (next.length && !next.some((entry) => entry.key === activeList.value)) {
            activeList.value = next[0]!.key;
        }
    },
    { immediate: true },
);

const activeIds = computed(() => {
    const docs = props.preview?.docs;
    if (!docs || activeList.value === "conflicts") return { ids: [] as string[], total: 0 };
    return docs[activeList.value];
});

const shortRev = (rev: string) => {
    const [generation, hash = ""] = rev.split("-");
    return `${generation}-${hash.slice(0, 7)}`;
};

const issueGlyph: Record<string, string> = { blocker: "⊘", warning: "▲", info: "i" };
const issueLabel: Record<string, string> = { blocker: "Blocker", warning: "Warning", info: "Note" };

const scanSteps = [
    "Handshake with both servers",
    "Reading both change feeds (ids and revisions only)",
    "Diffing revision trees with _revs_diff",
    "Checking jobs, validators and existing conflicts",
];
</script>

<template>
    <div class="pf">
        <!-- Scanning -->
        <div v-if="loading" class="pf-scan" role="status">
            <p class="pf-kicker">Preflight · nothing is written</p>
            <h3 class="pf-scan__title">Analyzing what this replication will <span class="pf-nowrap">do<span class="pf-ellipsis" aria-hidden="true" /></span></h3>
            <ol class="pf-scan__steps">
                <li v-for="(step, index) in scanSteps" :key="step" :style="{ animationDelay: `${index * 0.35}s` }">
                    <span class="pf-scan__bar" aria-hidden="true"><span :style="{ animationDelay: `${index * 0.4}s` }" /></span>
                    {{ step }}
                </li>
            </ol>
        </div>

        <!-- The preview request itself failed -->
        <div v-else-if="error" class="pf-verdict pf-verdict--blocked" role="alert">
            <span class="pf-verdict__glyph" aria-hidden="true">
                <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M5.6 18.4 18.4 5.6" /></svg>
            </span>
            <div class="pf-verdict__text">
                <p class="pf-kicker">Preflight failed</p>
                <h3>Could not analyze this replication</h3>
                <p>{{ error }}</p>
            </div>
            <button type="button" class="pf-retry" @click="emit('retry')">Run checks again</button>
        </div>

        <template v-else-if="preview">
            <!-- Verdict -->
            <div class="pf-verdict" :class="`pf-verdict--${preview.verdict.level}`">
                <span class="pf-verdict__glyph" aria-hidden="true">
                    <svg v-if="preview.verdict.level === 'safe'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m7.5 12.4 3 3 6-6.4" /></svg>
                    <svg v-else-if="preview.verdict.level === 'in-sync'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M7.5 10h9M7.5 14h9" /></svg>
                    <svg v-else-if="preview.verdict.level === 'review'" viewBox="0 0 24 24"><path d="M12 3.2 21 19H3z" /><path d="M12 9.5v4.2M12 16.3v.4" /></svg>
                    <svg v-else viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M5.6 18.4 18.4 5.6" /></svg>
                </span>
                <div class="pf-verdict__text">
                    <p class="pf-kicker">Verdict · analyzed in {{ (preview.durationMs / 1000).toFixed(1) }}s</p>
                    <h3 id="pf-verdict-title">{{ preview.verdict.title }}</h3>
                    <p>{{ preview.verdict.detail }}</p>
                </div>
            </div>

            <!-- Direction semantics -->
            <p class="pf-route">
                <span class="pf-route__end"><b>{{ sourceName }}</b> {{ sourceHost }}</span>
                <svg class="pf-route__arrow" viewBox="0 0 48 12" aria-hidden="true"><path d="M0 6h44M38 1l6 5-6 5" /></svg>
                <span class="pf-route__end"><b>{{ targetName }}</b> {{ targetHost }}</span>
                <span class="pf-route__note">One-way copy. Documents that exist only on {{ targetName.toLowerCase() }} are never touched.</span>
            </p>

            <!-- Counts -->
            <dl v-if="preview.complete" class="pf-tiles">
                <div v-for="tile in tiles" :key="tile.key" class="pf-tile" :class="`pf-tile--${tile.tone}`">
                    <dt>{{ tile.label }}</dt>
                    <dd>{{ fmt(tile.value) }}</dd>
                    <span class="pf-tile__hint">{{ tile.hint }}</span>
                </div>
            </dl>

            <!-- Issues -->
            <ul v-if="preview.issues.length" class="pf-issues" aria-label="Findings">
                <li v-for="issue in preview.issues" :key="issue.code" class="pf-issue" :class="`pf-issue--${issue.level}`">
                    <span class="pf-issue__tag"><span aria-hidden="true">{{ issueGlyph[issue.level] }}</span> {{ issueLabel[issue.level] }}</span>
                    <div>
                        <p class="pf-issue__title">{{ issue.title }}</p>
                        <p v-if="issue.detail" class="pf-issue__detail">{{ issue.detail }}</p>
                    </div>
                </li>
            </ul>

            <!-- Affected documents -->
            <details v-if="lists.length" class="pf-docs">
                <summary>
                    <span>Show affected documents</span>
                    <span class="pf-docs__count">{{ fmt(affectedTotal) }}</span>
                </summary>
                <div class="pf-docs__tabs" role="group" aria-label="Document list">
                    <button
                        v-for="entry in lists"
                        :key="entry.key"
                        type="button"
                        :aria-pressed="activeList === entry.key"
                        @click="activeList = entry.key"
                    >
                        {{ entry.label }} <span>{{ fmt(entry.total) }}</span>
                    </button>
                </div>
                <ul v-if="activeList === 'conflicts'" class="pf-docs__list pf-docs__list--conflicts">
                    <li v-for="item in preview.docs.conflicts.items" :key="item.id">
                        <code class="pf-docs__id">{{ item.id }}</code>
                        <span class="pf-docs__revs">
                            <span :class="{ 'is-winner': item.winner === 'source' }">{{ sourceName.toLowerCase() }} {{ shortRev(item.sourceRev) }}</span>
                            <span aria-hidden="true">vs</span>
                            <span :class="{ 'is-winner': item.winner === 'target' }">{{ targetName.toLowerCase() }} {{ shortRev(item.targetRev) }}</span>
                            <em>wins: {{ item.winner === "source" ? sourceName.toLowerCase() : targetName.toLowerCase() }}</em>
                        </span>
                    </li>
                    <li v-if="preview.docs.conflicts.total > preview.docs.conflicts.items.length" class="pf-docs__more">
                        and {{ fmt(preview.docs.conflicts.total - preview.docs.conflicts.items.length) }} more
                    </li>
                </ul>
                <ul v-else class="pf-docs__list">
                    <li v-for="id in activeIds.ids" :key="id"><code class="pf-docs__id">{{ id }}</code><button v-if="activeList === 'existingConflicts'" type="button" @click="emit('resolve', id)">Compare / resolve</button></li>
                    <li v-if="activeIds.total > activeIds.ids.length" class="pf-docs__more">
                        and {{ fmt(activeIds.total - activeIds.ids.length) }} more
                    </li>
                </ul>
            </details>
        </template>
    </div>
</template>

<style scoped>
.pf { display: grid; gap: 1.1rem; }
.pf :where(h3, p, ul, ol, li, dl, dd, dt) { margin: 0; padding: 0; }
.pf-kicker { color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.6875rem; letter-spacing: 0.14em; text-transform: uppercase; }

/* Scanning */
.pf-scan { display: grid; gap: 0.9rem; }
.pf-scan__title { font-size: 1.25rem; font-weight: 500; letter-spacing: -0.015em; }
.pf-nowrap { white-space: nowrap; }
.pf-ellipsis::after { content: "…"; animation: pf-dots 1.4s steps(4, end) infinite; display: inline-block; width: 1.2em; overflow: hidden; vertical-align: bottom; }
@keyframes pf-dots { from { width: 0; } to { width: 1.2em; } }
.pf-scan__steps { display: grid; gap: 0.6rem; list-style: none; }
.pf-scan__steps li { display: grid; grid-template-columns: 5.5rem 1fr; gap: 0.9rem; align-items: center; color: var(--mc-dim); font-size: 0.875rem; opacity: 0; animation: pf-in 500ms ease forwards; }
.pf-scan__bar { position: relative; height: 3px; overflow: hidden; border-radius: 3px; background: var(--mc-line); }
.pf-scan__bar span { position: absolute; inset: 0 auto 0 0; width: 40%; border-radius: inherit; background: linear-gradient(90deg, transparent, var(--mc-signal)); animation: pf-scan 1.6s ease-in-out infinite; }
@keyframes pf-scan { from { transform: translateX(-100%); } to { transform: translateX(260%); } }
@keyframes pf-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

/* Verdict */
.pf-verdict { --tone: var(--mc-signal); display: grid; grid-template-columns: auto 1fr auto; gap: 1rem; align-items: center; padding: 1rem 1.1rem; border: 1px solid color-mix(in srgb, var(--tone) 38%, transparent); border-radius: 14px; background: linear-gradient(110deg, color-mix(in srgb, var(--tone) 14%, transparent), transparent 70%); }
.pf-verdict--safe { --tone: var(--mc-good); }
.pf-verdict--in-sync { --tone: var(--mc-signal); }
.pf-verdict--review { --tone: var(--mc-warn); }
.pf-verdict--blocked { --tone: var(--mc-bad); }
.pf-verdict__glyph { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 50%; background: color-mix(in srgb, var(--tone) 16%, transparent); color: var(--tone); box-shadow: 0 0 24px color-mix(in srgb, var(--tone) 30%, transparent); }
.pf-verdict__glyph svg { width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.pf-verdict__text { display: grid; gap: 0.2rem; min-width: 0; }
.pf-verdict__text h3 { color: var(--mc-ink); font-size: 1.375rem; font-weight: 600; letter-spacing: -0.02em; line-height: 1.2; }
.pf-verdict__text p:last-child { color: var(--mc-ink-soft); }
.pf-verdict .pf-kicker { color: color-mix(in srgb, var(--tone) 75%, var(--mc-dim)); }
.pf-retry { padding: 0.5rem 0.9rem; border: 1px solid color-mix(in srgb, var(--tone) 50%, transparent); border-radius: 999px; background: transparent; color: var(--mc-ink); font: inherit; font-size: 0.8125rem; cursor: pointer; }
.pf-retry:hover { background: color-mix(in srgb, var(--tone) 14%, transparent); }
.pf-retry:focus-visible { outline: 2px solid var(--mc-signal); outline-offset: 2px; }

/* Route */
.pf-route { display: flex; flex-wrap: wrap; gap: 0.35rem 0.75rem; align-items: center; color: var(--mc-ink-soft); font-size: 0.8125rem; }
.pf-route__end { font-family: var(--mc-mono); font-size: 0.75rem; }
.pf-route__end b { margin-right: 0.35rem; color: var(--mc-ink); font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; }
.pf-route__arrow { width: 2.5rem; height: 0.75rem; fill: none; stroke: var(--mc-signal); stroke-width: 1.4; }
.pf-route__note { flex-basis: 100%; color: var(--mc-dim); }

/* Tiles */
.pf-tiles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); border: 1px solid var(--mc-line); border-radius: 12px; overflow: hidden; }
.pf-tile { --tone: var(--mc-ink); position: relative; display: grid; gap: 0.15rem; padding: 0.8rem 0.9rem 0.85rem; border-right: 1px solid var(--mc-line); }
.pf-tile:last-child { border-right: 0; }
.pf-tile dt { color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.65rem; letter-spacing: 0.14em; text-transform: uppercase; }
.pf-tile dd { color: var(--tone); font-family: var(--mc-mono); font-size: 1.5rem; font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.pf-tile__hint { color: var(--mc-faint); font-size: 0.72rem; }
.pf-tile--signal { --tone: var(--mc-signal); }
.pf-tile--warn { --tone: var(--mc-warn); }
.pf-tile--bad { --tone: var(--mc-bad); background: linear-gradient(180deg, color-mix(in srgb, var(--mc-bad) 10%, transparent), transparent); }
.pf-tile--quiet dd { color: var(--mc-ink-soft); }
.pf-tile--signal dd, .pf-tile--warn dd, .pf-tile--bad dd { text-shadow: 0 0 18px color-mix(in srgb, var(--tone) 45%, transparent); }

/* Issues */
.pf-issues { display: grid; gap: 0.1rem; list-style: none; }
.pf-issue { --tone: var(--mc-dim); display: grid; grid-template-columns: 6.25rem 1fr; gap: 0.85rem; align-items: baseline; padding: 0.65rem 0; border-top: 1px solid var(--mc-line); }
.pf-issue:first-child { border-top: 0; }
.pf-issue--blocker { --tone: var(--mc-bad); }
.pf-issue--warning { --tone: var(--mc-warn); }
.pf-issue--info { --tone: var(--mc-signal-dim); }
.pf-issue__tag { display: inline-flex; gap: 0.4rem; align-items: center; justify-self: start; padding: 0.15rem 0.5rem; border: 1px solid color-mix(in srgb, var(--tone) 45%, transparent); border-radius: 4px; color: var(--tone); font-family: var(--mc-mono); font-size: 0.65rem; letter-spacing: 0.12em; text-transform: uppercase; white-space: nowrap; }
.pf-issue__title { color: var(--mc-ink); font-weight: 500; }
.pf-issue--info .pf-issue__title { color: var(--mc-ink-soft); font-weight: 400; }
.pf-issue__detail { margin-top: 0.15rem !important; color: var(--mc-dim); font-size: 0.8125rem; }

/* Affected docs */
.pf-docs { border: 1px solid var(--mc-line); border-radius: 12px; background: rgb(255 255 255 / 0.015); }
.pf-docs summary { display: flex; gap: 0.6rem; align-items: center; padding: 0.75rem 0.95rem; color: var(--mc-ink); font-size: 0.875rem; cursor: pointer; list-style: none; }
.pf-docs summary::-webkit-details-marker { display: none; }
.pf-docs summary::before { content: ""; width: 0.45rem; height: 0.45rem; border-right: 1.5px solid var(--mc-dim); border-bottom: 1.5px solid var(--mc-dim); transform: rotate(-45deg); transition: transform 180ms ease; }
.pf-docs[open] summary::before { transform: rotate(45deg); }
.pf-docs summary:focus-visible { outline: 2px solid var(--mc-signal); outline-offset: -2px; border-radius: 12px; }
.pf-docs__count { margin-left: auto; color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.75rem; }
.pf-docs__tabs { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0 0.95rem 0.75rem; }
.pf-docs__tabs button { padding: 0.3rem 0.65rem; border: 1px solid var(--mc-line); border-radius: 999px; background: transparent; color: var(--mc-dim); font: inherit; font-size: 0.75rem; cursor: pointer; }
.pf-docs__tabs button span { margin-left: 0.25rem; font-family: var(--mc-mono); }
.pf-docs__tabs button[aria-pressed="true"] { border-color: color-mix(in srgb, var(--mc-signal) 55%, transparent); background: color-mix(in srgb, var(--mc-signal) 12%, transparent); color: var(--mc-ink); }
.pf-docs__tabs button:focus-visible { outline: 2px solid var(--mc-signal); outline-offset: 2px; }
.pf-docs__list { display: grid; max-height: 15rem; overflow: auto; padding: 0 0.95rem 0.85rem !important; list-style: none; scrollbar-color: var(--mc-line-strong) transparent; }
.pf-docs__list li { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; justify-content: space-between; padding: 0.35rem 0; border-top: 1px dashed var(--mc-line); }
.pf-docs__id { overflow-wrap: anywhere; color: var(--mc-ink-soft); font-family: var(--mc-mono); font-size: 0.78rem; }
.pf-docs__revs { display: inline-flex; flex-wrap: wrap; gap: 0.5rem; color: var(--mc-faint); font-family: var(--mc-mono); font-size: 0.72rem; }
.pf-docs__revs .is-winner { color: var(--mc-warn); }
.pf-docs__revs em { color: var(--mc-dim); font-style: normal; }
.pf-docs__more { color: var(--mc-dim); font-size: 0.78rem; }

@media (max-width: 760px) {
    .pf-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .pf-tile:nth-child(3n) { border-right: 0; }
    .pf-tile:nth-child(-n + 3) { border-bottom: 1px solid var(--mc-line); }
}
@media (max-width: 520px) {
    .pf-verdict { grid-template-columns: auto 1fr; }
    .pf-retry { grid-column: 1 / -1; justify-self: start; }
    .pf-verdict__text h3 { font-size: 1.15rem; }
    .pf-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .pf-tile:nth-child(3n) { border-right: 1px solid var(--mc-line); }
    .pf-tile:nth-child(2n) { border-right: 0; }
    .pf-tile:nth-child(-n + 4) { border-bottom: 1px solid var(--mc-line); }
    .pf-issue { grid-template-columns: 1fr; gap: 0.35rem; }
    .pf-scan__steps li { grid-template-columns: 3rem 1fr; }
}
@media (prefers-reduced-motion: reduce) {
    .pf-scan__steps li { animation: none; opacity: 1; }
    .pf-scan__bar span { animation: none; width: 100%; opacity: 0.4; }
    .pf-nowrap { white-space: nowrap; }
.pf-ellipsis::after { animation: none; width: 1.2em; }
}
</style>
