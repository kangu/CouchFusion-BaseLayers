<script setup lang="ts">
/**
 * "Mission control" dialog for replicating one database: first a preflight (what will
 * happen, conflicts, blockers) with a confirm step, then a live view of the running job.
 *
 * Driven purely by props; the page owns the requests and polling. Uses the native
 * <dialog> (showModal) for focus trapping and Esc, like the compare dialog. Closing it
 * never stops a running replication.
 */
import SatelliteLink from "#database/components/datasync/SatelliteLink.vue";
import PreflightReport from "#database/components/datasync/PreflightReport.vue";
import LiveTelemetry from "#database/components/datasync/LiveTelemetry.vue";
import type { ReplicationPreviewResponse } from "#database/utils/replication-preview";
import {
    buildLiveView,
    packetDensity,
    type ReplicationTelemetry,
    type SatellitePhase,
} from "#database/utils/replication-progress";

const props = withDefaults(
    defineProps<{
        open: boolean;
        dbName: string;
        direction: "down" | "up";
        remoteLabel: string;
        mode: "preflight" | "live";
        previewLoading?: boolean;
        previewError?: string | null;
        preview?: ReplicationPreviewResponse | null;
        /** The confirm request is in flight. */
        starting?: boolean;
        startError?: string | null;
        telemetry?: ReplicationTelemetry | null;
        /** Fixed clock for previews/tests; the dialog ticks its own clock otherwise. */
        now?: number | null;
    }>(),
    {
        previewLoading: false,
        previewError: null,
        preview: null,
        starting: false,
        startError: null,
        telemetry: null,
        now: null,
    },
);

const emit = defineEmits<{
    (event: "close"): void;
    (event: "confirm"): void;
    (event: "rerun"): void;
    (event: "resolve", id: string): void;
}>();

const dialogRef = ref<HTMLDialogElement | null>(null);
const titleId = useId();
const clock = ref(Date.now());
let clockTimer: ReturnType<typeof setInterval> | null = null;
let previousOverflow: string | null = null;

const currentNow = computed(() => props.now ?? clock.value);
const view = computed(() => (props.telemetry ? buildLiveView(props.telemetry, currentNow.value) : null));
const isUp = computed(() => props.direction === "up");
const verdictLevel = computed(() => props.preview?.verdict.level ?? null);
const isBlocked = computed(() => verdictLevel.value === "blocked");
const conflicts = computed(() => props.preview?.counts.conflicts ?? 0);

const phase = computed<SatellitePhase>(() => {
    if (props.mode === "live" && view.value) {
        if (view.value.stage === "failed") return "failed";
        if (view.value.stage === "complete") return "complete";
        if (view.value.stalled) return "stalled";
        return "running";
    }
    if (props.mode === "live") return "running";
    if (props.previewLoading) return "scanning";
    if (props.previewError || isBlocked.value) return "blocked";
    if (props.preview) return "ready";
    return "scanning";
});

const phaseLabel = computed(() => {
    switch (phase.value) {
        case "scanning":
            return "Acquiring signal";
        case "ready":
            return verdictLevel.value === "review" ? "Link locked · review" : "Link locked";
        case "blocked":
            return "No link";
        case "stalled":
            return "Link stalled";
        case "failed":
            return "Signal lost";
        case "complete":
            return "Transmission complete";
        default:
            return view.value?.stage === "preparing" ? "Handshake" : isUp.value ? "Transmitting" : "Receiving";
    }
});

const remoteSide = computed(() =>
    props.preview ? (props.direction === "down" ? props.preview.source : props.preview.target) : null,
);
const localSide = computed(() =>
    props.preview ? (props.direction === "down" ? props.preview.target : props.preview.source) : null,
);
/** A server that could not be read is "unknown", not "no database". */
const unreadable = computed(() =>
    new Set(
        (props.preview?.issues ?? [])
            .map((issue) => /^(remote|local)-(unreachable|timeout|auth|http|config)$/.exec(issue.code)?.[1])
            .filter(Boolean),
    ),
);
const docsLabel = (side: { exists: boolean; docCount: number | null; side: "remote" | "local" } | null) => {
    if (!side) return "—";
    if (unreadable.value.has(side.side)) return "not readable";
    if (!side.exists) return "no database";
    return side.docCount == null ? "—" : `${side.docCount.toLocaleString("en-US")} docs`;
};

const confirmLabel = computed(() => (isUp.value ? "Push to remote" : "Replicate down"));
const canConfirm = computed(
    () => props.mode === "preflight" && !props.previewLoading && !props.previewError && Boolean(props.preview) && !isBlocked.value && !props.starting,
);
const isRunning = computed(() => props.mode === "live" && view.value != null && view.value.stage !== "complete" && view.value.stage !== "failed");

const sceneLabel = computed(() => {
    const route = isUp.value ? "from this server up to the remote" : "from the remote down to this server";
    const pct = view.value?.progress != null ? `, ${Math.round(view.value.progress * 100)} percent` : "";
    return `Replication of ${props.dbName} ${route}: ${phaseLabel.value}${props.mode === "live" ? pct : ""}.`;
});

// Screen readers hear stage changes and every 25 %, not every poll.
const announcement = ref("");
watch(
    () => {
        if (props.mode === "preflight") {
            return props.previewLoading ? "Analyzing the replication." : props.preview ? `${props.preview.verdict.title}. ${props.preview.verdict.detail}` : props.previewError ?? "";
        }
        const progress = view.value?.progress;
        const bucket = progress == null ? "" : `${Math.floor(progress * 4) * 25} percent.`;
        return `${phaseLabel.value}. ${view.value?.stage === "complete" ? "" : bucket}`;
    },
    (text) => {
        announcement.value = text;
    },
    { immediate: true },
);

// == dialog plumbing ==
const lockScroll = () => {
    if (previousOverflow === null) {
        previousOverflow = document.body.style.overflow || "";
        document.body.style.overflow = "hidden";
    }
};
const unlockScroll = () => {
    if (previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
        previousOverflow = null;
    }
};

const startClock = () => {
    if (!clockTimer) {
        clock.value = Date.now();
        clockTimer = setInterval(() => (clock.value = Date.now()), 1000);
    }
};
const stopClock = () => {
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = null;
};

const syncOpen = () => {
    const dialog = dialogRef.value;
    if (!dialog) return;
    if (props.open && !dialog.open) {
        dialog.showModal();
        lockScroll();
        startClock();
    } else if (!props.open && dialog.open) {
        dialog.close();
        unlockScroll();
        stopClock();
    }
};

watch(() => props.open, () => nextTick(syncOpen));
onMounted(syncOpen);
onBeforeUnmount(() => {
    stopClock();
    unlockScroll();
    if (dialogRef.value?.open) dialogRef.value.close();
});

/** Esc: let the page decide (it keeps the replication running). */
const onCancel = (event: Event) => {
    event.preventDefault();
    emit("close");
};
/** A click on the backdrop (the dialog box itself, outside the panel) closes. */
const onDialogClick = (event: MouseEvent) => {
    if (event.target === dialogRef.value) emit("close");
};
</script>

<template>
    <dialog
        ref="dialogRef"
        class="mc"
        :aria-labelledby="titleId"
        @cancel="onCancel"
        @click="onDialogClick"
    >
        <div class="mc-panel" :class="`mc-panel--${phase}`">
            <header class="mc-head">
                <div class="mc-head__title">
                    <p class="mc-kicker">
                        <span class="mc-kicker__dot" aria-hidden="true" />
                        Data sync · {{ isUp ? "uplink" : "downlink" }} console
                    </p>
                    <h2 :id="titleId">
                        {{ isUp ? "Replicate up" : "Replicate down" }}
                        <code>{{ dbName }}</code>
                    </h2>
                </div>
                <button type="button" class="mc-close" :aria-label="isRunning ? 'Close (the replication keeps running)' : 'Close'" @click="emit('close')">
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
                </button>
            </header>

            <div class="mc-body">
                <section class="mc-scene" aria-label="Link visualization">
                    <SatelliteLink
                        :phase="phase"
                        :direction="direction"
                        :progress="view?.progress ?? (mode === 'live' ? 0 : null)"
                        :density="view ? packetDensity(view.rate, view.stage) : 1"
                        :conflicts="conflicts"
                        :active="open"
                        :label="sceneLabel"
                    />
                    <div class="mc-stations">
                        <div class="mc-station mc-station--remote">
                            <span class="mc-station__role">Remote{{ !isUp ? " · source" : " · target" }}</span>
                            <span class="mc-station__host">{{ remoteLabel }}</span>
                            <span class="mc-station__meta">{{ docsLabel(remoteSide) }}</span>
                        </div>
                        <div class="mc-phase" :class="`mc-phase--${phase}`">
                            <span class="mc-phase__glyph" aria-hidden="true" />
                            {{ phaseLabel }}
                        </div>
                        <div class="mc-station mc-station--local">
                            <span class="mc-station__role">Local{{ isUp ? " · source" : " · target" }}</span>
                            <span class="mc-station__host">this server</span>
                            <span class="mc-station__meta">{{ docsLabel(localSide) }}</span>
                        </div>
                    </div>
                </section>

                <section class="mc-content">
                    <PreflightReport
                        v-if="mode === 'preflight'"
                        :loading="previewLoading"
                        :error="previewError"
                        :preview="preview"
                        :direction="direction"
                        :remote-label="remoteLabel"
                        @retry="emit('rerun')"
                        @resolve="emit('resolve', $event)"
                    />
                    <LiveTelemetry v-else-if="telemetry && view" :telemetry="telemetry" :view="view" />
                </section>
            </div>

            <footer class="mc-foot">
                <p v-if="startError" class="mc-foot__error" role="alert">{{ startError }}</p>
                <p v-else-if="mode === 'preflight' && isBlocked" class="mc-foot__hint">Fix the blocker above, then run the checks again.</p>
                <p v-else-if="mode === 'preflight' && preview && isUp && !isBlocked" class="mc-foot__hint mc-foot__hint--warn">This writes to {{ remoteLabel }}.</p>
                <p v-else-if="isRunning" class="mc-foot__hint">You can close this window. The replication keeps running and the table shows its status.</p>
                <p v-else class="mc-foot__hint" />

                <div class="mc-foot__actions">
                    <template v-if="mode === 'preflight'">
                        <button type="button" class="mc-btn" @click="emit('close')">Cancel</button>
                        <button v-if="previewError || isBlocked" type="button" class="mc-btn" :disabled="previewLoading" @click="emit('rerun')">Run checks again</button>
                        <button
                            type="button"
                            class="mc-btn mc-btn--primary"
                            :class="{ 'mc-btn--warn': verdictLevel === 'review' }"
                            :disabled="!canConfirm"
                            @click="emit('confirm')"
                        >
                            <span v-if="starting" class="mc-spinner" aria-hidden="true" />
                            <svg v-else viewBox="0 0 16 16" aria-hidden="true">
                                <path v-if="isUp" d="M8 13.5v-10M3.5 7.5 8 3l4.5 4.5" />
                                <path v-else d="M8 2.5v10M3.5 8.5 8 13l4.5-4.5" />
                            </svg>
                            {{ starting ? "Starting…" : confirmLabel }}
                        </button>
                    </template>
                    <template v-else>
                        <button v-if="view?.stage === 'failed'" type="button" class="mc-btn" @click="emit('rerun')">Run checks again</button>
                        <button type="button" class="mc-btn" :class="{ 'mc-btn--primary': view?.stage === 'complete' }" @click="emit('close')">
                            {{ view?.stage === "complete" ? "Done" : "Close" }}
                        </button>
                    </template>
                </div>
            </footer>

            <p class="mc-sr" aria-live="polite" aria-atomic="true">{{ announcement }}</p>
        </div>
    </dialog>
</template>

<style scoped>
/* Always dark, whatever the admin theme: a mission-control panel. */
.mc {
    --mc-void: #03050b;
    --mc-surface: #070c18;
    --mc-line: rgb(150 178 230 / 0.13);
    --mc-line-strong: rgb(150 178 230 / 0.26);
    --mc-ink: #edf2fb;
    --mc-ink-soft: #b9c4d8;
    --mc-dim: #8492aa;
    --mc-faint: #5b677d;
    --mc-signal: #8be9ff;
    --mc-signal-dim: #6aa9c4;
    --mc-good: #57f2a8;
    --mc-warn: #ffbf5a;
    --mc-bad: #ff5c6c;
    --mc-sans: var(--aw-font-ui, "Geist", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
    --mc-mono: var(--aw-font-mono, "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace);
    width: min(1040px, calc(100vw - 2rem));
    max-width: none;
    height: auto;
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: 0;
    overflow: visible;
    border: 0;
    background: transparent;
    color: var(--mc-ink);
    font-family: var(--mc-sans);
    font-size: 0.875rem;
    line-height: 1.5;
    color-scheme: dark;
}
.mc::backdrop { background: radial-gradient(ellipse at 50% 30%, rgb(8 16 36 / 0.7), rgb(1 2 6 / 0.88)); backdrop-filter: blur(6px); }
.mc[open] .mc-panel { animation: mc-enter 420ms cubic-bezier(0.22, 1, 0.36, 1); }
@keyframes mc-enter { from { opacity: 0; transform: translateY(14px) scale(0.985); } }
.mc *, .mc *::before, .mc *::after { box-sizing: border-box; }
.mc :where(h2, p) { margin: 0; }

.mc-panel {
    position: relative;
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 2rem);
    overflow: hidden;
    border: 1px solid var(--mc-line-strong);
    border-radius: 20px;
    background:
        radial-gradient(120% 70% at 50% -10%, rgb(32 70 140 / 0.35), transparent 60%),
        linear-gradient(180deg, #060b18 0%, var(--mc-void) 55%);
    box-shadow: 0 40px 120px -20px rgb(0 0 0 / 0.8), inset 0 1px 0 rgb(255 255 255 / 0.05);
}
/* Fine scanlines + corner brackets: the HUD frame. */
.mc-panel::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(180deg, rgb(255 255 255 / 0.012) 0 1px, transparent 1px 3px); }
.mc-panel::after { content: ""; position: absolute; inset: 10px; pointer-events: none; border-radius: 12px; background:
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) top left / 14px 1px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) top left / 1px 14px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) top right / 14px 1px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) top right / 1px 14px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) bottom left / 14px 1px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) bottom left / 1px 14px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) bottom right / 14px 1px no-repeat,
    linear-gradient(var(--mc-line-strong), var(--mc-line-strong)) bottom right / 1px 14px no-repeat; }

/* Header */
.mc-head { position: relative; z-index: 1; display: flex; gap: 1rem; align-items: flex-start; justify-content: space-between; padding: 1.35rem 1.6rem 0.4rem; }
.mc-head__title { display: grid; gap: 0.3rem; min-width: 0; }
.mc-kicker { display: inline-flex; gap: 0.5rem; align-items: center; color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.6875rem; letter-spacing: 0.16em; text-transform: uppercase; }
.mc-kicker__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--mc-signal); box-shadow: 0 0 10px var(--mc-signal); animation: mc-blink 2s ease-in-out infinite; }
.mc-panel--complete .mc-kicker__dot { background: var(--mc-good); box-shadow: 0 0 10px var(--mc-good); }
.mc-panel--failed .mc-kicker__dot, .mc-panel--blocked .mc-kicker__dot { background: var(--mc-bad); box-shadow: 0 0 10px var(--mc-bad); }
@keyframes mc-blink { 50% { opacity: 0.3; } }
.mc-head h2 { display: flex; flex-wrap: wrap; gap: 0.25rem 0.7rem; align-items: baseline; font-size: clamp(1.3rem, 3vw, 1.75rem); font-weight: 600; letter-spacing: -0.03em; line-height: 1.15; }
.mc-head h2 code { overflow-wrap: anywhere; color: var(--mc-signal); font-family: var(--mc-mono); font-size: 0.62em; font-weight: 400; letter-spacing: 0; }
.mc-close { display: grid; flex: none; place-items: center; width: 2.4rem; height: 2.4rem; border: 1px solid var(--mc-line-strong); border-radius: 50%; background: rgb(255 255 255 / 0.02); color: var(--mc-ink-soft); cursor: pointer; transition: border-color 160ms ease, color 160ms ease, transform 160ms ease; }
.mc-close svg { width: 0.9rem; height: 0.9rem; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
.mc-close:hover { border-color: var(--mc-signal); color: var(--mc-ink); transform: rotate(90deg); }
.mc-close:focus-visible, .mc-btn:focus-visible { outline: 2px solid var(--mc-signal); outline-offset: 3px; }

/* Body */
.mc-body { position: relative; z-index: 1; flex: 1 1 auto; min-height: 0; overflow-y: auto; scrollbar-color: var(--mc-line-strong) transparent; }
.mc-scene { position: relative; padding: 0 0.6rem; }
.mc-scene :deep(.sat) { max-height: 34vh; margin: -0.6rem auto -0.4rem; }
.mc-stations { display: grid; grid-template-columns: 1fr auto 1fr; gap: 0.75rem; align-items: center; padding: 0 1rem 1rem; }
.mc-station { display: grid; gap: 0.1rem; min-width: 0; }
.mc-station--local { text-align: right; justify-items: end; }
.mc-station__role { font-family: var(--mc-mono); font-size: 0.625rem; letter-spacing: 0.16em; text-transform: uppercase; }
.mc-station--remote .mc-station__role { color: #7fb4ff; }
.mc-station--local .mc-station__role { color: #f3ad6d; }
.mc-station__host { max-width: 100%; overflow: hidden; color: var(--mc-ink); font-family: var(--mc-mono); font-size: 0.8125rem; text-overflow: ellipsis; white-space: nowrap; }
.mc-station__meta { color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.72rem; }
.mc-phase { --tone: var(--mc-signal); display: inline-flex; gap: 0.5rem; align-items: center; padding: 0.4rem 0.85rem; border: 1px solid color-mix(in srgb, var(--tone) 40%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--tone) 8%, rgb(3 6 14 / 0.6)); color: var(--tone); font-family: var(--mc-mono); font-size: 0.6875rem; letter-spacing: 0.16em; text-transform: uppercase; white-space: nowrap; }
.mc-phase--complete { --tone: var(--mc-good); }
.mc-phase--stalled { --tone: var(--mc-warn); }
.mc-phase--failed, .mc-phase--blocked { --tone: var(--mc-bad); }
.mc-phase__glyph { width: 7px; height: 7px; border-radius: 50%; background: var(--tone); box-shadow: 0 0 8px var(--tone); }
.mc-phase--scanning .mc-phase__glyph { border-radius: 0; animation: mc-spin 1.2s linear infinite; }
.mc-phase--running .mc-phase__glyph { animation: mc-blink 0.9s ease-in-out infinite; }
.mc-phase--failed .mc-phase__glyph, .mc-phase--blocked .mc-phase__glyph { border-radius: 1px; transform: rotate(45deg); }
@keyframes mc-spin { to { transform: rotate(360deg); } }

.mc-content { padding: 1.25rem 1.6rem 1.5rem; border-top: 1px solid var(--mc-line); background: linear-gradient(180deg, rgb(7 12 24 / 0.6), rgb(3 5 11 / 0.2)); }

/* Footer */
.mc-foot { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: 0.75rem 1.25rem; align-items: center; justify-content: space-between; padding: 0.9rem 1.6rem 1.1rem; border-top: 1px solid var(--mc-line); background: rgb(3 5 11 / 0.85); }
.mc-foot__hint { flex: 1 1 16rem; color: var(--mc-dim); font-size: 0.8125rem; }
.mc-foot__hint--warn { color: var(--mc-warn); }
.mc-foot__error { flex: 1 1 16rem; color: var(--mc-bad); font-size: 0.8125rem; }
.mc-foot__actions { display: flex; flex-wrap: wrap; gap: 0.6rem; margin-left: auto; }
.mc-btn { display: inline-flex; gap: 0.5rem; align-items: center; justify-content: center; min-height: 2.6rem; padding: 0.5rem 1.15rem; border: 1px solid var(--mc-line-strong); border-radius: 10px; background: rgb(255 255 255 / 0.03); color: var(--mc-ink); font: inherit; font-size: 0.875rem; font-weight: 500; cursor: pointer; transition: background 160ms ease, border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease; }
.mc-btn svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.mc-btn:hover:not(:disabled) { border-color: var(--mc-signal); background: rgb(139 233 255 / 0.06); }
.mc-btn:active:not(:disabled) { transform: scale(0.98); }
.mc-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.mc-btn--primary { border-color: transparent; background: linear-gradient(180deg, #a6f0ff, #5fd3f3); color: #021019; font-weight: 600; box-shadow: 0 0 0 1px rgb(139 233 255 / 0.4), 0 8px 30px -8px rgb(95 211 243 / 0.65); }
.mc-btn--primary:hover:not(:disabled) { background: linear-gradient(180deg, #c3f6ff, #74dcf6); box-shadow: 0 0 0 1px rgb(139 233 255 / 0.6), 0 10px 36px -8px rgb(95 211 243 / 0.85); }
.mc-btn--warn { background: linear-gradient(180deg, #ffd690, #f3a93d); color: #1f1100; box-shadow: 0 0 0 1px rgb(255 191 90 / 0.4), 0 8px 30px -8px rgb(243 169 61 / 0.6); }
.mc-btn--warn:hover:not(:disabled) { background: linear-gradient(180deg, #ffe2ae, #f7b65a); box-shadow: 0 0 0 1px rgb(255 191 90 / 0.6), 0 10px 36px -8px rgb(243 169 61 / 0.8); }
.mc-btn--primary:disabled { background: rgb(255 255 255 / 0.06); color: var(--mc-dim); box-shadow: none; }
.mc-spinner { width: 0.95rem; height: 0.95rem; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: mc-spin 0.8s linear infinite; }
.mc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (max-width: 640px) {
    .mc { width: 100vw; max-height: 100dvh; height: 100dvh; }
    .mc-panel { height: 100dvh; max-height: 100dvh; border: 0; border-radius: 0; }
    .mc-panel::after { display: none; }
    .mc-head { padding: 1rem 1rem 0.2rem; }
    .mc-scene { padding: 0; }
    .mc-scene :deep(.sat) { margin: 0 auto; }
    .mc-stations { grid-template-columns: 1fr 1fr; padding: 0 1rem 0.9rem; }
    .mc-phase { grid-column: 1 / -1; grid-row: 1; justify-self: center; }
    .mc-content { padding: 1.1rem 1rem 1.25rem; }
    .mc-foot { padding: 0.75rem 1rem calc(0.9rem + env(safe-area-inset-bottom)); }
    .mc-foot__actions { width: 100%; }
    .mc-foot__actions .mc-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
    .mc[open] .mc-panel, .mc-kicker__dot, .mc-phase__glyph, .mc-spinner { animation: none; }
    .mc-close:hover { transform: none; }
}
</style>

<style>
/* Unscoped on purpose: keeps the host app's bare element rules (p/h2/h3 sizes and line-heights)
   out of the console. Specificity (0,1,0) beats `p {}` but loses to the components' own classes. */
.mc :where(p, li, dd, dt, h2, h3) { margin: 0; font-size: inherit; font-weight: inherit; line-height: 1.5; }
.mc :where(h2, h3) { line-height: 1.2; }
</style>
