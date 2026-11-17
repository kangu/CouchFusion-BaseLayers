<script setup lang="ts">
/**
 * Live readout of a running replication: stage stepper, hero percentage, tweened counters,
 * throughput / ETA, and an activity log. Props only (telemetry + the view computed for "now").
 */
import TweenNumber from "#database/components/datasync/TweenNumber.vue";
import {
    formatDuration,
    formatMissionClock,
    formatRate,
    shortSeq,
    type LiveStage,
    type LiveView,
    type ReplicationTelemetry,
} from "#database/utils/replication-progress";

const props = defineProps<{
    telemetry: ReplicationTelemetry;
    view: LiveView;
}>();

const steps: Array<{ key: LiveStage; label: string }> = [
    { key: "preparing", label: "Preparing" },
    { key: "transferring", label: "Transferring" },
    { key: "finalizing", label: "Finalizing" },
    { key: "complete", label: "Complete" },
];
const order: Record<LiveStage, number> = { preparing: 0, transferring: 1, finalizing: 2, complete: 3, failed: -1 };

/** Index of the stage reached; a failure keeps the last stage it got to. */
const reachedIndex = computed(() => {
    if (props.view.stage !== "failed") return order[props.view.stage];
    const { stats } = props.telemetry;
    return stats.docsWritten > 0 || stats.revisionsChecked > 0 ? 1 : 0;
});

const stepState = (index: number) => {
    if (props.view.stage === "complete") return "done";
    if (index < reachedIndex.value) return "done";
    if (index === reachedIndex.value) return props.view.stage === "failed" ? "failed" : props.view.stalled ? "stalled" : "current";
    return "todo";
};

const percent = computed(() => (props.view.progress == null ? null : props.view.progress * 100));
const percentDecimals = computed(() => (percent.value != null && percent.value > 0 && percent.value < 10 ? 1 : 0));
const fmt = (value: number) => value.toLocaleString("en-US");

const headline = computed(() => {
    const { stage, stalled } = props.view;
    if (stage === "complete") return props.telemetry.stats.docWriteFailures > 0 ? "Transmission complete, with failures" : "Transmission complete";
    if (stage === "failed") return "Signal lost";
    if (stalled) return "Link stalled";
    if (stage === "preparing") return "Establishing link";
    if (stage === "finalizing") return "Finalizing checkpoints";
    return props.telemetry.direction === "down" ? "Receiving from remote" : "Transmitting to remote";
});

const subline = computed(() => {
    const { stats, expectedWrites } = props.telemetry;
    if (props.view.stage === "complete") {
        return `${fmt(stats.docsWritten)} docs written in ${formatDuration(props.view.elapsedMs)}`;
    }
    if (props.view.stalled) {
        return "No new activity for a while. CouchDB may be retrying; the job is still registered.";
    }
    if (expectedWrites != null && expectedWrites > 0) return `${fmt(stats.docsWritten)} of ~${fmt(expectedWrites)} docs written`;
    return `${fmt(stats.docsWritten)} docs written`;
});

const clock = (at: number) => formatMissionClock(at - props.telemetry.requestedAt);
const recentLog = computed(() => [...props.telemetry.log].reverse().slice(0, 9));
</script>

<template>
    <div class="lt" :class="[`lt--${view.stage}`, { 'lt--stalled': view.stalled }]">
        <!-- Stage stepper -->
        <ol class="lt-steps" aria-label="Replication stages">
            <li
                v-for="(step, index) in steps"
                :key="step.key"
                :class="`is-${stepState(index)}`"
                :aria-current="stepState(index) === 'current' ? 'step' : undefined"
            >
                <span class="lt-steps__mark" aria-hidden="true">
                    <svg v-if="stepState(index) === 'done'" viewBox="0 0 12 12"><path d="m2.5 6.3 2.2 2.2 4.8-5" /></svg>
                    <svg v-else-if="stepState(index) === 'failed'" viewBox="0 0 12 12"><path d="M3 3l6 6M9 3 3 9" /></svg>
                    <span v-else>{{ index + 1 }}</span>
                </span>
                <span class="lt-steps__label">{{ step.label }}</span>
                <span class="lt-sr">{{ stepState(index) === "done" ? "(done)" : stepState(index) === "current" ? "(in progress)" : stepState(index) === "failed" ? "(failed)" : "" }}</span>
            </li>
        </ol>

        <!-- Hero -->
        <div class="lt-hero">
            <div class="lt-hero__pct" aria-hidden="true">
                <template v-if="percent != null">
                    <TweenNumber :value="percent" :decimals="percentDecimals" /><small>%</small>
                </template>
                <template v-else>––<small>%</small></template>
            </div>
            <div class="lt-hero__text">
                <p class="lt-kicker">{{ telemetry.direction === "down" ? "Downlink" : "Uplink" }} · {{ formatMissionClock(view.elapsedMs) }}</p>
                <h3>{{ headline }}</h3>
                <p class="lt-hero__sub">{{ subline }}</p>
            </div>
            <div class="lt-bar" aria-hidden="true">
                <span :style="{ transform: `scaleX(${view.progress ?? 0})` }" />
                <i v-for="mark in 9" :key="mark" :style="{ left: `${mark * 10}%` }" />
            </div>
        </div>

        <!-- Error -->
        <div v-if="telemetry.error && view.stage === 'failed'" class="lt-error" role="alert">
            <span class="lt-kicker">CouchDB reported</span>
            <code>{{ telemetry.error }}</code>
        </div>
        <div v-else-if="telemetry.warning" class="lt-warning">
            <span class="lt-kicker">Retrying after</span>
            <code>{{ telemetry.warning }}</code>
        </div>

        <!-- Counters -->
        <dl class="lt-counters">
            <div>
                <dt>Docs written</dt>
                <dd><TweenNumber :value="telemetry.stats.docsWritten" /></dd>
            </div>
            <div>
                <dt>Docs read</dt>
                <dd><TweenNumber :value="telemetry.stats.docsRead" /></dd>
            </div>
            <div>
                <dt>Pending changes</dt>
                <dd>
                    <TweenNumber v-if="telemetry.stats.changesPending != null" :value="telemetry.stats.changesPending" />
                    <template v-else>–</template>
                </dd>
            </div>
            <div :class="{ 'is-bad': telemetry.stats.docWriteFailures > 0 }">
                <dt>Write failures</dt>
                <dd>
                    <span v-if="telemetry.stats.docWriteFailures > 0" aria-hidden="true" class="lt-bang">!</span>
                    <TweenNumber :value="telemetry.stats.docWriteFailures" />
                </dd>
            </div>
        </dl>

        <div class="lt-split">
            <!-- Rates -->
            <dl class="lt-readout">
                <div><dt>Throughput</dt><dd>{{ formatRate(view.rate) }} <small>docs/s</small></dd></div>
                <div><dt>ETA</dt><dd>{{ view.etaSeconds != null ? formatDuration(view.etaSeconds * 1000) : view.stage === "complete" ? "done" : "–" }}</dd></div>
                <div><dt>Elapsed</dt><dd>{{ formatDuration(view.elapsedMs) }}</dd></div>
                <div><dt>Checkpoint</dt><dd>{{ shortSeq(telemetry.stats.checkpointedSourceSeq) ?? "–" }} <small>seq</small></dd></div>
                <div><dt>Revs checked</dt><dd>{{ fmt(telemetry.stats.revisionsChecked) }}</dd></div>
                <div><dt>Job state</dt><dd class="lt-state">{{ telemetry.state.replace("_", " ") }}</dd></div>
            </dl>

            <!-- Log -->
            <div class="lt-log">
                <p class="lt-kicker">Activity</p>
                <ol>
                    <li v-for="(entry, index) in recentLog" :key="`${entry.at}-${index}-${entry.text}`" :class="`is-${entry.tone}`">
                        <time>{{ clock(entry.at) }}</time>
                        <span>{{ entry.text }}</span>
                    </li>
                </ol>
            </div>
        </div>
    </div>
</template>

<style scoped>
.lt { display: grid; gap: 1.15rem; }
.lt :where(h3, p, ol, li, dl, dt, dd) { margin: 0; padding: 0; }
.lt-kicker { color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.6875rem; letter-spacing: 0.14em; text-transform: uppercase; }
.lt-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* Stepper */
.lt-steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); list-style: none; counter-reset: step; }
.lt-steps li { position: relative; display: flex; gap: 0.55rem; align-items: center; padding-top: 0.75rem; color: var(--mc-faint); font-family: var(--mc-mono); font-size: 0.6875rem; letter-spacing: 0.12em; text-transform: uppercase; }
.lt-steps li::before { content: ""; position: absolute; inset: 0 0.4rem auto 0; height: 2px; border-radius: 2px; background: var(--mc-line); }
.lt-steps li.is-done::before { background: var(--mc-good); box-shadow: 0 0 10px color-mix(in srgb, var(--mc-good) 60%, transparent); }
.lt-steps li.is-current::before { background: linear-gradient(90deg, var(--mc-signal), color-mix(in srgb, var(--mc-signal) 20%, transparent)); background-size: 200% 100%; animation: lt-run 1.6s linear infinite; }
.lt-steps li.is-stalled::before { background: var(--mc-warn); }
.lt-steps li.is-failed::before { background: var(--mc-bad); }
@keyframes lt-run { from { background-position: 100% 0; } to { background-position: -100% 0; } }
.lt-steps__mark { display: grid; flex: none; place-items: center; width: 1.35rem; height: 1.35rem; border: 1px solid var(--mc-line-strong); border-radius: 50%; font-size: 0.625rem; letter-spacing: 0; }
.lt-steps__mark svg { width: 0.7rem; height: 0.7rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.lt-steps li.is-done { color: var(--mc-ink-soft); }
.lt-steps li.is-done .lt-steps__mark { border-color: var(--mc-good); color: var(--mc-good); }
.lt-steps li.is-current { color: var(--mc-ink); }
.lt-steps li.is-current .lt-steps__mark { border-color: var(--mc-signal); color: var(--mc-signal); box-shadow: 0 0 0 4px color-mix(in srgb, var(--mc-signal) 14%, transparent); }
.lt-steps li.is-stalled { color: var(--mc-warn); }
.lt-steps li.is-stalled .lt-steps__mark { border-color: var(--mc-warn); }
.lt-steps li.is-failed { color: var(--mc-bad); }
.lt-steps li.is-failed .lt-steps__mark { border-color: var(--mc-bad); }

/* Hero */
.lt-hero { display: grid; grid-template-columns: auto 1fr; gap: 0.35rem 1.4rem; align-items: end; }
.lt-hero__pct { color: var(--mc-ink); font-size: clamp(3rem, 9vw, 4.75rem); font-weight: 300; font-variant-numeric: tabular-nums; letter-spacing: -0.05em; line-height: 0.9; text-shadow: 0 0 34px color-mix(in srgb, var(--lt-tone, var(--mc-signal)) 40%, transparent); }
.lt-hero__pct small { margin-left: 0.1em; color: var(--mc-dim); font-size: 0.4em; font-weight: 400; letter-spacing: 0; }
.lt--complete { --lt-tone: var(--mc-good); }
.lt--failed { --lt-tone: var(--mc-bad); }
.lt--stalled { --lt-tone: var(--mc-warn); }
.lt-hero__text { display: grid; gap: 0.2rem; padding-bottom: 0.2rem; }
.lt-hero__text h3 { color: var(--lt-tone, var(--mc-ink)); font-size: 1.2rem; font-weight: 600; letter-spacing: -0.015em; }
.lt--transferring:not(.lt--stalled) .lt-hero__text h3, .lt--preparing:not(.lt--stalled) .lt-hero__text h3, .lt--finalizing .lt-hero__text h3 { color: var(--mc-ink); }
.lt-hero__sub { color: var(--mc-ink-soft); font-size: 0.875rem; }
.lt-bar { position: relative; grid-column: 1 / -1; height: 6px; margin-top: 0.6rem; overflow: hidden; border-radius: 6px; background: var(--mc-line); }
.lt-bar span { position: absolute; inset: 0; transform-origin: left; border-radius: inherit; background: linear-gradient(90deg, color-mix(in srgb, var(--lt-tone, var(--mc-signal)) 40%, transparent), var(--lt-tone, var(--mc-signal))); box-shadow: 0 0 14px var(--lt-tone, var(--mc-signal)); transition: transform 900ms cubic-bezier(0.22, 1, 0.36, 1); }
.lt-bar i { position: absolute; top: 0; bottom: 0; width: 1px; background: rgb(3 6 14 / 0.75); }

/* Error / warning */
.lt-error, .lt-warning { display: grid; gap: 0.3rem; padding: 0.75rem 0.9rem; border-left: 2px solid var(--mc-bad); border-radius: 4px; background: color-mix(in srgb, var(--mc-bad) 10%, transparent); }
.lt-warning { border-left-color: var(--mc-warn); background: color-mix(in srgb, var(--mc-warn) 8%, transparent); }
.lt-error code, .lt-warning code { overflow-wrap: anywhere; color: var(--mc-ink); font-family: var(--mc-mono); font-size: 0.78rem; }

/* Counters */
.lt-counters { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; overflow: hidden; border: 1px solid var(--mc-line); border-radius: 12px; background: var(--mc-line); }
.lt-counters > div { display: grid; gap: 0.25rem; padding: 0.8rem 0.95rem; background: var(--mc-surface); }
.lt-counters dt { color: var(--mc-dim); font-family: var(--mc-mono); font-size: 0.65rem; letter-spacing: 0.14em; text-transform: uppercase; }
.lt-counters dd { color: var(--mc-ink); font-family: var(--mc-mono); font-size: 1.55rem; font-weight: 500; letter-spacing: -0.02em; }
.lt-counters .is-bad dd { color: var(--mc-bad); text-shadow: 0 0 16px color-mix(in srgb, var(--mc-bad) 50%, transparent); }
.lt-bang { display: inline-grid; place-items: center; width: 1.1rem; height: 1.1rem; margin-right: 0.35rem; border-radius: 50%; background: var(--mc-bad); color: #1a0306; font-size: 0.75rem; font-weight: 700; vertical-align: 0.2em; }

/* Readout + log */
.lt-split { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 1.25rem; }
.lt-readout { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.85rem 1rem; align-content: start; }
.lt-readout dt { color: var(--mc-faint); font-family: var(--mc-mono); font-size: 0.625rem; letter-spacing: 0.14em; text-transform: uppercase; }
.lt-readout dd { color: var(--mc-ink); font-family: var(--mc-mono); font-size: 1rem; font-variant-numeric: tabular-nums; }
.lt-readout small { color: var(--mc-dim); font-size: 0.7rem; }
.lt-state { text-transform: capitalize; }
.lt-log { display: grid; gap: 0.5rem; align-content: start; min-width: 0; padding-left: 1.25rem; border-left: 1px solid var(--mc-line); }
.lt-log ol { display: grid; gap: 0.3rem; list-style: none; }
.lt-log li { display: grid; grid-template-columns: 4.1rem 1fr; gap: 0.6rem; color: var(--mc-ink-soft); font-family: var(--mc-mono); font-size: 0.75rem; line-height: 1.45; animation: lt-log-in 420ms ease both; }
.lt-log li:first-child { color: var(--mc-ink); }
.lt-log li:nth-child(n + 5) { opacity: 0.55; }
.lt-log time { color: var(--mc-faint); }
.lt-log li.is-good span { color: var(--mc-good); }
.lt-log li.is-warn span { color: var(--mc-warn); }
.lt-log li.is-bad span { color: var(--mc-bad); }
.lt-log span { overflow-wrap: anywhere; }
@keyframes lt-log-in { from { opacity: 0; transform: translateY(-4px); } }

@media (max-width: 760px) {
    .lt-split { grid-template-columns: 1fr; }
    .lt-log { padding-left: 0; padding-top: 1rem; border-top: 1px solid var(--mc-line); border-left: 0; }
}
@media (max-width: 520px) {
    .lt-steps__label { font-size: 0.56rem; letter-spacing: 0.06em; }
    .lt-steps li { flex-direction: column; align-items: flex-start; gap: 0.35rem; }
    .lt-hero { grid-template-columns: 1fr; }
    .lt-counters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .lt-counters dd { font-size: 1.3rem; }
}
@media (prefers-reduced-motion: reduce) {
    .lt-steps li.is-current::before { animation: none; background: var(--mc-signal); }
    .lt-bar span { transition: none; }
    .lt-log li { animation: none; }
}
</style>
