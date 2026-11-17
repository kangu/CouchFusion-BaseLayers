<script setup lang="ts">
/**
 * The resolver's queue rail: conflicted documents of one database side, with search, side
 * switch, skeletons, empty / error states and the bulk "keep winners" entry point. Resolved
 * documents animate out (the parent removes them). Arrow keys move through the list.
 * Props only; the resolver owns the data.
 */
import { shortRev } from "#database/utils/conflict-diff";
import type { ConflictListItem, ConflictSide } from "#database/utils/conflict-resolution";

export interface QueueEntry extends ConflictListItem {
    /** Busy / outcome marker while the doc is being resolved or after a partial result. */
    state?: "resolving" | "partial" | "stale" | null;
}

// props
const props = defineProps<{
    items: QueueEntry[];
    activeId: string | null;
    loading: boolean;
    error: string | null;
    filter: string;
    side: ConflictSide;
    /** Counts per side for the switch; null = unknown / not scanned. */
    sideCounts: Record<ConflictSide, number | null>;
    remoteLabel: string;
    /** Total before the search filter. */
    total: number;
    truncated: boolean;
    partial: string | null;
    scannedAt: string | null;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "update:filter", value: string): void;
    (event: "update:side", value: ConflictSide): void;
    (event: "rescan"): void;
    (event: "bulk"): void;
}>();

// local data
const searchRef = ref<HTMLInputElement | null>(null);

// computed
const scannedLabel = computed(() =>
    props.scannedAt ? new Date(props.scannedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
);
const showSkeleton = computed(() => props.loading && !props.items.length);
const isEmpty = computed(() => !props.loading && !props.error && props.total === 0);
const noMatches = computed(() => !isEmpty.value && !props.items.length && Boolean(props.filter) && !props.loading);
const sides: Array<{ value: ConflictSide; label: string }> = [
    { value: "local", label: "This server" },
    { value: "remote", label: "Remote" },
];

// local page api
/** Arrow keys / Home / End move focus and selection through the list. */
const onListKeydown = (event: KeyboardEvent) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>("button.cq-item"));
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === "ArrowDown") next = Math.min(buttons.length - 1, current + 1);
    if (event.key === "ArrowUp") next = Math.max(0, current - 1);
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = buttons.length - 1;
    buttons[next]?.focus();
    const id = buttons[next]?.dataset.id;
    if (id) emit("select", id);
};

/** Focuses the search field (the resolver's "/" shortcut). */
const focusSearch = () => searchRef.value?.focus();

defineExpose({ focusSearch });
</script>

<template>
    <div class="cq">
        <div class="cq-head">
            <div class="cq-sides" role="radiogroup" aria-label="Server">
                <button
                    v-for="option in sides"
                    :key="option.value"
                    type="button"
                    role="radio"
                    class="cq-side"
                    :aria-checked="side === option.value"
                    :title="option.value === 'remote' ? remoteLabel : 'The CouchDB of this site'"
                    @click="emit('update:side', option.value)"
                >
                    <span>{{ option.label }}</span>
                    <span class="cq-side__count" :class="{ 'is-hot': (sideCounts[option.value] ?? 0) > 0 }">
                        {{ sideCounts[option.value] ?? "–" }}
                    </span>
                </button>
            </div>
            <label class="cq-search">
                <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
                <span class="cq-sr">Filter conflicted documents</span>
                <input
                    ref="searchRef"
                    :value="filter"
                    type="search"
                    placeholder="Filter by id"
                    spellcheck="false"
                    aria-keyshortcuts="/"
                    @input="emit('update:filter', ($event.target as HTMLInputElement).value)"
                />
                <kbd aria-hidden="true">/</kbd>
            </label>
        </div>

        <!-- loading -->
        <ul v-if="showSkeleton" class="cq-list" aria-busy="true" aria-label="Loading conflicted documents">
            <li v-for="index in 7" :key="index" class="cq-skeleton" :style="{ animationDelay: `${index * 70}ms` }">
                <span :style="{ width: `${52 + ((index * 17) % 38)}%` }" />
                <span />
            </li>
        </ul>

        <!-- error -->
        <div v-else-if="error && !items.length" class="cq-state cq-state--error" role="alert">
            <p class="cq-state__title">Could not list conflicts</p>
            <p class="cq-state__text">{{ error }}</p>
            <button type="button" class="cq-btn" @click="emit('rescan')">Try again</button>
        </div>

        <!-- nothing conflicted -->
        <div v-else-if="isEmpty" class="cq-state cq-state--empty">
            <svg class="cq-state__art" viewBox="0 0 96 64" aria-hidden="true">
                <path class="cq-art-branch" d="M14 50 C 34 50, 38 18, 58 18" />
                <path class="cq-art-branch" d="M14 50 C 34 50, 40 50, 58 50" />
                <path class="cq-art-trunk" d="M58 18 C 70 18, 70 34, 82 34 M58 50 C 70 50, 70 34, 82 34" />
                <circle class="cq-art-node" cx="14" cy="50" r="4" />
                <circle class="cq-art-node" cx="58" cy="18" r="4" />
                <circle class="cq-art-node" cx="58" cy="50" r="4" />
                <circle class="cq-art-done" cx="82" cy="34" r="7" />
                <path class="cq-art-check" d="m78.8 34.2 2.2 2.2 4-4.4" />
            </svg>
            <p class="cq-state__title">No conflicts</p>
            <p class="cq-state__text">
                Every document {{ side === "remote" ? `on ${remoteLabel}` : "on this server" }} has a single live revision.
            </p>
            <button type="button" class="cq-btn" :disabled="loading" @click="emit('rescan')">Check again</button>
        </div>

        <!-- list -->
        <template v-else>
            <p v-if="noMatches" class="cq-nomatch">No conflicted document matches “{{ filter }}”.</p>
            <TransitionGroup
                tag="ul"
                name="cq"
                class="cq-list"
                aria-label="Conflicted documents"
                @keydown="onListKeydown"
            >
                <li v-for="item in items" :key="item.id" class="cq-row">
                    <button
                        type="button"
                        class="cq-item"
                        :class="{ 'is-active': item.id === activeId, [`is-${item.state}`]: Boolean(item.state) }"
                        :data-id="item.id"
                        :aria-current="item.id === activeId ? 'true' : undefined"
                        :tabindex="item.id === activeId || (!activeId && item === items[0]) ? 0 : -1"
                        @click="emit('select', item.id)"
                    >
                        <span class="cq-item__id">
                            <span v-if="item.isDesign" class="cq-tag">design</span>
                            {{ item.id }}
                        </span>
                        <span class="cq-item__meta">
                            <span class="cq-item__rev">{{ shortRev(item.winnerRev) }}</span>
                            <span class="cq-item__branches">+{{ item.conflictRevs.length }} branch{{ item.conflictRevs.length === 1 ? "" : "es" }}</span>
                            <span v-if="item.state === 'resolving'" class="cq-spinner" aria-label="Resolving" />
                            <span v-else-if="item.state === 'partial'" class="cq-flag cq-flag--warn">partly resolved</span>
                            <span v-else-if="item.state === 'stale'" class="cq-flag">changed</span>
                        </span>
                    </button>
                </li>
            </TransitionGroup>
        </template>

        <footer class="cq-foot">
            <p v-if="partial || truncated" class="cq-foot__note">
                {{ partial || `Showing the first ${items.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}.` }}
            </p>
            <div class="cq-foot__row">
                <button type="button" class="cq-link" :disabled="loading" @click="emit('rescan')">
                    <span v-if="loading" class="cq-spinner" aria-hidden="true" />
                    {{ loading ? "Scanning…" : "Rescan" }}
                </button>
                <span v-if="scannedLabel && !loading" class="cq-foot__time">checked {{ scannedLabel }}</span>
                <button v-if="total > 1" type="button" class="cq-btn cq-btn--bulk" :disabled="loading" @click="emit('bulk')">
                    Keep all winners…
                </button>
            </div>
        </footer>
    </div>
</template>

<style scoped>
.cq { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.cq-head { display: grid; gap: 0.6rem; padding: 0.9rem 0.9rem 0.7rem; border-bottom: 1px solid var(--cr-line); }
.cq-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; padding: 2px; border-radius: 9px; background: var(--cr-sunken); }
.cq-side { display: inline-flex; gap: 0.4rem; align-items: center; justify-content: center; min-height: 2rem; padding: 0.25rem 0.5rem; border: 0; border-radius: 7px; background: transparent; color: var(--cr-muted); font-size: 0.78rem; font-weight: 500; cursor: pointer; transition: background 160ms ease, color 160ms ease, box-shadow 160ms ease; }
.cq-side[aria-checked="true"] { background: var(--cr-surface); color: var(--cr-ink); box-shadow: 0 1px 2px rgb(15 19 25 / 0.08), 0 0 0 1px var(--cr-line); }
.cq-side:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 1px; }
.cq-side__count { min-width: 1.4rem; padding: 0 0.35rem; border-radius: 999px; background: var(--cr-line); color: var(--cr-muted); font-family: var(--cr-mono); font-size: 0.68rem; line-height: 1.25rem; text-align: center; }
.cq-side__count.is-hot { background: var(--cr-chg-soft); color: var(--cr-chg); }
.cq-search { position: relative; display: flex; align-items: center; }
.cq-search svg { position: absolute; left: 0.6rem; width: 0.85rem; height: 0.85rem; fill: none; stroke: var(--cr-muted); stroke-width: 1.6; stroke-linecap: round; pointer-events: none; }
.cq-search input { width: 100%; min-height: 2.1rem; padding: 0.35rem 1.8rem 0.35rem 1.85rem; border: 1px solid var(--cr-line-strong); border-radius: var(--cr-radius-sm); background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.8125rem; }
.cq-search input:focus-visible { outline: 2px solid var(--cr-accent-soft); border-color: var(--cr-accent); }
.cq-search kbd { position: absolute; right: 0.5rem; padding: 0 0.3rem; border: 1px solid var(--cr-line-strong); border-radius: 4px; color: var(--cr-muted); font-family: var(--cr-mono); font-size: 0.65rem; line-height: 1.1rem; pointer-events: none; }
.cq-search input:focus + kbd, .cq-search input:not(:placeholder-shown) + kbd { display: none; }

.cq-list { position: relative; flex: 1 1 auto; min-height: 0; margin: 0; padding: 0.35rem; overflow-y: auto; list-style: none; scrollbar-width: thin; }
.cq-row { margin: 0; }
.cq-item { position: relative; display: grid; gap: 0.2rem; width: 100%; padding: 0.55rem 0.7rem 0.55rem 0.85rem; border: 0; border-radius: var(--cr-radius-sm); background: transparent; color: var(--cr-ink); text-align: left; cursor: pointer; transition: background 140ms ease; }
.cq-item::before { content: ""; position: absolute; left: 0.3rem; top: 0.55rem; bottom: 0.55rem; width: 3px; border-radius: 3px; background: transparent; transition: background 160ms ease; }
.cq-item:hover { background: var(--cr-sunken); }
.cq-item.is-active { background: var(--cr-accent-soft); }
.cq-item.is-active::before { background: var(--cr-accent); }
.cq-item:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: -2px; }
.cq-item.is-resolving { opacity: 0.6; }
.cq-item__id { overflow: hidden; font-family: var(--cr-mono); font-size: 0.78rem; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.cq-item__meta { display: flex; flex-wrap: wrap; gap: 0.25rem 0.6rem; align-items: center; color: var(--cr-muted); font-size: 0.7rem; }
.cq-item__rev { font-family: var(--cr-mono); }
.cq-item__branches { color: var(--cr-chg); font-weight: 500; }
.cq-tag { display: inline-block; margin-right: 0.3rem; padding: 0 0.3rem; border-radius: 4px; background: var(--cr-sunken); color: var(--cr-muted); font-size: 0.62rem; letter-spacing: 0.04em; text-transform: uppercase; vertical-align: 1px; }
.cq-flag { padding: 0 0.35rem; border-radius: 4px; background: var(--cr-sunken); font-size: 0.65rem; }
.cq-flag--warn { background: var(--cr-chg-soft); color: var(--cr-chg); }

/* Resolved docs leave: fade + slide, then the list closes the gap. */
.cq-move, .cq-enter-active, .cq-leave-active { transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease; }
.cq-enter-from { opacity: 0; transform: translateY(-4px); }
.cq-leave-to { opacity: 0; transform: translateX(18px) scale(0.98); }
.cq-leave-active { position: absolute; left: 0.35rem; right: 0.35rem; }

.cq-skeleton { display: grid; gap: 0.35rem; padding: 0.65rem 0.85rem; animation: cq-pulse 1.4s ease-in-out infinite; }
.cq-skeleton span { display: block; height: 0.65rem; border-radius: 4px; background: var(--cr-sunken); }
.cq-skeleton span:last-child { width: 38%; height: 0.5rem; }
@keyframes cq-pulse { 50% { opacity: 0.45; } }

.cq-state { display: grid; flex: 1 1 auto; gap: 0.45rem; align-content: center; justify-items: center; padding: 1.5rem 1.25rem; text-align: center; }
.cq-state__title { font-size: 0.95rem; font-weight: 600; }
.cq-state__text { max-width: 17rem; color: var(--cr-muted); font-size: 0.8rem; }
.cq-state--error .cq-state__title { color: var(--cr-del); }
.cq-state .cq-btn { margin-top: 0.35rem; }
.cq-state__art { width: 6.5rem; height: auto; margin-bottom: 0.25rem; overflow: visible; }
.cq-art-branch, .cq-art-trunk { fill: none; stroke: var(--cr-line-strong); stroke-width: 2; stroke-linecap: round; }
.cq-art-trunk { stroke: var(--cr-add); stroke-dasharray: 60; stroke-dashoffset: 60; animation: cq-draw 900ms 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
.cq-art-node { fill: var(--cr-surface); stroke: var(--cr-line-strong); stroke-width: 2; }
.cq-art-done { fill: var(--cr-add); opacity: 0; animation: cq-pop 420ms 900ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards; transform-origin: 82px 34px; }
.cq-art-check { fill: none; stroke: #fff; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; opacity: 0; animation: cq-fade 200ms 1150ms forwards; }
@keyframes cq-draw { to { stroke-dashoffset: 0; } }
@keyframes cq-pop { from { opacity: 0; transform: scale(0.4); } to { opacity: 1; transform: scale(1); } }
@keyframes cq-fade { to { opacity: 1; } }
.cq-nomatch { padding: 1rem 0.9rem 0; color: var(--cr-muted); font-size: 0.8rem; }

.cq-foot { display: grid; gap: 0.45rem; padding: 0.65rem 0.9rem 0.8rem; border-top: 1px solid var(--cr-line); }
.cq-foot__note { color: var(--cr-chg); font-size: 0.72rem; }
.cq-foot__row { display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: center; }
.cq-foot__time { color: var(--cr-faint); font-size: 0.7rem; }
.cq-btn { display: inline-flex; gap: 0.4rem; align-items: center; justify-content: center; min-height: 2rem; padding: 0.3rem 0.75rem; border: 1px solid var(--cr-line-strong); border-radius: var(--cr-radius-sm); background: var(--cr-surface); color: var(--cr-ink); font: inherit; font-size: 0.78rem; font-weight: 500; white-space: nowrap; cursor: pointer; transition: border-color 140ms ease, color 140ms ease; }
.cq-btn:hover:not(:disabled) { border-color: var(--cr-accent); color: var(--cr-accent-text); }
.cq-btn:disabled { opacity: 0.5; cursor: default; }
.cq-btn:focus-visible, .cq-link:focus-visible { outline: 2px solid var(--cr-accent); outline-offset: 2px; }
.cq-btn--bulk { margin-left: auto; }
.cq-link { display: inline-flex; gap: 0.35rem; align-items: center; padding: 0; border: 0; background: none; color: var(--cr-accent-text); font: inherit; font-size: 0.78rem; cursor: pointer; }
.cq-link:disabled { color: var(--cr-muted); cursor: default; }
.cq-spinner { display: inline-block; width: 0.7rem; height: 0.7rem; border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: cq-spin 0.8s linear infinite; }
@keyframes cq-spin { to { transform: rotate(360deg); } }
.cq-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (prefers-reduced-motion: reduce) {
    .cq-move, .cq-enter-active, .cq-leave-active, .cq-side, .cq-item { transition: none; }
    .cq-skeleton, .cq-spinner { animation-duration: 3s; }
    .cq-art-trunk, .cq-art-done, .cq-art-check { animation: none; opacity: 1; stroke-dashoffset: 0; }
}
</style>
