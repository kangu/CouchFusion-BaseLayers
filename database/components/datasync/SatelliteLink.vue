<script setup lang="ts">
/**
 * The "satellite network" scene of the replication console: the remote and the local
 * CouchDB as two planets with ground stations, a relay satellite between them and data
 * packets travelling along the beams in the replication direction.
 *
 * Purely driven by props so it can be rendered for any state. Packets and the small
 * orbiting satellites run on one requestAnimationFrame loop that writes SVG attributes
 * directly (no Vue re-render per frame) and stops when the scene is inactive, the tab is
 * hidden, or the user prefers reduced motion (then a static, still informative frame shows).
 */
import type { SatellitePhase } from "#database/utils/replication-progress";

const props = withDefaults(
    defineProps<{
        phase: SatellitePhase;
        direction: "down" | "up";
        /** 0..1 fills the orbit arc; null = unknown. */
        progress?: number | null;
        /** Packets per second while running. */
        density?: number;
        /** Conflicts foreseen by the preflight: shown as interference flares on the beams. */
        conflicts?: number;
        /** False pauses all motion (e.g. dialog closed). */
        active?: boolean;
        label?: string;
    }>(),
    { progress: null, density: 2, conflicts: 0, active: true, label: "" },
);

type Point = { x: number; y: number };

// Scene geometry (viewBox 960 x 340).
const REMOTE: Point = { x: 150, y: 270 };
const LOCAL: Point = { x: 812, y: 276 };
const REMOTE_ANTENNA: Point = { x: 180, y: 188 };
const LOCAL_ANTENNA: Point = { x: 788, y: 206 };
const SAT: Point = { x: 480, y: 92 };
const SAT_DISH: Point = { x: 480, y: 108 };
const HOP1_CONTROL: Point = { x: 268, y: 70 };
const HOP2_CONTROL: Point = { x: 700, y: 72 };
const ORBIT = { cx: 480, cy: 300, rx: 400, ry: 208 };
/** The progress orbit: a lower arc between the planets that fills from source to target. */
const PROGRESS = { cx: 480, cy: 334, rx: 268, ry: 190 };

const quad = (a: Point, c: Point, b: Point, t: number): Point => {
    const u = 1 - t;
    return {
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    };
};
const quadAngle = (a: Point, c: Point, b: Point, t: number): number => {
    const dx = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
    const dy = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
    return (Math.atan2(dy, dx) * 180) / Math.PI;
};

/** Position on the two-hop relay for u in [0, 2], following the replication direction. */
const relayPoint = (u: number, direction: "down" | "up"): { p: Point; angle: number } => {
    if (direction === "down") {
        if (u <= 1) return { p: quad(REMOTE_ANTENNA, HOP1_CONTROL, SAT_DISH, u), angle: quadAngle(REMOTE_ANTENNA, HOP1_CONTROL, SAT_DISH, u) };
        const t = u - 1;
        return { p: quad(SAT_DISH, HOP2_CONTROL, LOCAL_ANTENNA, t), angle: quadAngle(SAT_DISH, HOP2_CONTROL, LOCAL_ANTENNA, t) };
    }
    if (u <= 1) return { p: quad(LOCAL_ANTENNA, HOP2_CONTROL, SAT_DISH, u), angle: quadAngle(LOCAL_ANTENNA, HOP2_CONTROL, SAT_DISH, u) };
    const t = u - 1;
    return { p: quad(SAT_DISH, HOP1_CONTROL, REMOTE_ANTENNA, t), angle: quadAngle(SAT_DISH, HOP1_CONTROL, REMOTE_ANTENNA, t) };
};

const hop1Path = `M ${REMOTE_ANTENNA.x} ${REMOTE_ANTENNA.y} Q ${HOP1_CONTROL.x} ${HOP1_CONTROL.y} ${SAT_DISH.x} ${SAT_DISH.y}`;
const hop2Path = `M ${SAT_DISH.x} ${SAT_DISH.y} Q ${HOP2_CONTROL.x} ${HOP2_CONTROL.y} ${LOCAL_ANTENNA.x} ${LOCAL_ANTENNA.y}`;
const orbitLeft = `${PROGRESS.cx - PROGRESS.rx} ${PROGRESS.cy}`;
const orbitRight = `${PROGRESS.cx + PROGRESS.rx} ${PROGRESS.cy}`;
/** Upper half of the main orbit, drawn from the source side to the target side. */
const progressArc = computed(() =>
    props.direction === "down"
        ? `M ${orbitLeft} A ${PROGRESS.rx} ${PROGRESS.ry} 0 0 1 ${orbitRight}`
        : `M ${orbitRight} A ${PROGRESS.rx} ${PROGRESS.ry} 0 0 0 ${orbitLeft}`,
);

/** Scale ticks on the progress arc: 0, 10, … 100 % (majors every 25). */
const ticks = Array.from({ length: 21 }, (_, index) => {
    const theta = Math.PI * (index / 20);
    const x = PROGRESS.cx - PROGRESS.rx * Math.cos(theta);
    const y = PROGRESS.cy - PROGRESS.ry * Math.sin(theta);
    // inward normal, so the scale sits inside the arc
    const nx = Math.cos(theta) * PROGRESS.ry;
    const ny = Math.sin(theta) * PROGRESS.rx;
    const length = Math.hypot(nx, ny);
    const major = index % 5 === 0;
    const size = major ? 9 : 4.5;
    return {
        x1: x,
        y1: y,
        x2: x + (nx / length) * size,
        y2: y + (ny / length) * size,
        major,
    };
});

// Deterministic starfield (same sky on every render, no hydration jitter).
const makeStars = (count: number, seed: number, maxR: number) => {
    let state = seed;
    const random = () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
    return Array.from({ length: count }, (_, index) => ({
        x: random() * 1000 - 20,
        y: random() * 340,
        r: 0.35 + random() * maxR,
        o: 0.25 + random() * 0.6,
        twinkle: index % 7 === 0,
        delay: `${(random() * 6).toFixed(2)}s`,
    }));
};
const farStars = makeStars(90, 7, 0.7);
const nearStars = makeStars(34, 91, 1.15);

const progressValue = computed(() =>
    props.phase === "complete" ? 1 : Math.max(0, Math.min(1, props.progress ?? 0)),
);
const conflictFlares = computed(() => {
    if (!props.conflicts || props.phase === "complete" || props.phase === "failed") return [];
    const count = Math.min(3, props.conflicts);
    const spots = [
        { at: quad(REMOTE_ANTENNA, HOP1_CONTROL, SAT_DISH, 0.58), delay: "0s" },
        { at: quad(SAT_DISH, HOP2_CONTROL, LOCAL_ANTENNA, 0.42), delay: "0.9s" },
        { at: quad(REMOTE_ANTENNA, HOP1_CONTROL, SAT_DISH, 0.26), delay: "1.7s" },
    ];
    return spots.slice(0, count);
});

/** Static packets for reduced motion: evenly spaced, with chevrons showing direction. */
const staticPackets = computed(() =>
    props.phase === "running" || props.phase === "stalled" || props.phase === "ready"
        ? [0.3, 0.62, 1.38, 1.7].map((u) => relayPoint(u, props.direction))
        : [],
);

// == motion ==
const POOL = 26;
const packetEls = ref<SVGGElement[]>([]);
const drifterA = ref<SVGGElement | null>(null);
const drifterB = ref<SVGGElement | null>(null);
const reducedMotion = ref(false);
let mediaQuery: MediaQueryList | null = null;
let frame = 0;
let lastTime = 0;
let spawnBudget = 0;
let orbitClock = 0;
const packets = Array.from({ length: POOL }, () => ({ alive: false, u: 0, speed: 1 }));

const motionProfile = computed(() => {
    switch (props.phase) {
        case "running":
            return { density: Math.max(0.4, props.density), tripSeconds: 2.4 };
        case "stalled":
            return { density: 0.35, tripSeconds: 11 };
        case "ready":
            return { density: 0.45, tripSeconds: 4.2 };
        default:
            return { density: 0, tripSeconds: 3 };
    }
});

const orbitPoint = (rx: number, ry: number, angle: number): Point => ({
    x: ORBIT.cx + rx * Math.cos(angle),
    y: ORBIT.cy + ry * Math.sin(angle),
});

const tick = (time: number) => {
    const dt = lastTime ? Math.min(0.05, (time - lastTime) / 1000) : 0;
    lastTime = time;
    const { density, tripSeconds } = motionProfile.value;

    spawnBudget += density * dt;
    while (spawnBudget >= 1) {
        spawnBudget -= 1;
        const slot = packets.find((packet) => !packet.alive);
        if (slot) {
            slot.alive = true;
            slot.u = 0;
            slot.speed = (2 / tripSeconds) * (0.86 + Math.random() * 0.28);
        }
    }

    packets.forEach((packet, index) => {
        const el = packetEls.value[index];
        if (!el) return;
        if (!packet.alive) {
            el.setAttribute("opacity", "0");
            return;
        }
        packet.u += packet.speed * dt;
        if (packet.u >= 2) {
            packet.alive = false;
            el.setAttribute("opacity", "0");
            return;
        }
        const { p, angle } = relayPoint(packet.u, props.direction);
        // Fade in at the source antenna and out at the target antenna.
        const edge = Math.min(packet.u, 2 - packet.u);
        el.setAttribute("opacity", String(Math.min(1, edge * 5)));
        el.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
    });

    orbitClock += dt;
    const a = orbitPoint(ORBIT.rx, ORBIT.ry, -Math.PI * 0.8 + orbitClock * 0.05);
    const b = orbitPoint(520, 268, Math.PI * 0.85 + orbitClock * 0.06);
    drifterA.value?.setAttribute("transform", `translate(${a.x.toFixed(1)} ${a.y.toFixed(1)})`);
    drifterB.value?.setAttribute("transform", `translate(${b.x.toFixed(1)} ${b.y.toFixed(1)})`);

    frame = requestAnimationFrame(tick);
};

const shouldAnimate = () =>
    props.active && !reducedMotion.value && typeof document !== "undefined" && document.visibilityState !== "hidden";

const syncLoop = () => {
    if (shouldAnimate()) {
        if (!frame) {
            lastTime = 0;
            frame = requestAnimationFrame(tick);
        }
    } else if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
    }
};

const onReducedMotionChange = () => {
    reducedMotion.value = Boolean(mediaQuery?.matches);
    syncLoop();
};

onMounted(() => {
    mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.value = mediaQuery.matches;
    mediaQuery.addEventListener("change", onReducedMotionChange);
    document.addEventListener("visibilitychange", syncLoop);
    syncLoop();
});

onBeforeUnmount(() => {
    mediaQuery?.removeEventListener("change", onReducedMotionChange);
    document.removeEventListener("visibilitychange", syncLoop);
    cancelAnimationFrame(frame);
    frame = 0;
});

watch(() => props.active, syncLoop);
watch(
    () => props.phase,
    (phase) => {
        // Clear packets in flight when the link drops or finishes.
        if (phase === "failed" || phase === "blocked" || phase === "complete" || phase === "scanning") {
            packets.forEach((packet) => (packet.alive = false));
        }
    },
);

const tone = computed(() => {
    switch (props.phase) {
        case "complete":
            return "good";
        case "failed":
        case "blocked":
            return "bad";
        case "stalled":
            return "warn";
        default:
            return "signal";
    }
});

const ariaLabel = computed(() => {
    if (props.label) return props.label;
    const route = props.direction === "down" ? "remote to local" : "local to remote";
    return `Satellite link, ${route}, ${props.phase}`;
});
</script>

<template>
    <svg
        class="sat"
        :class="[`sat--${phase}`, `sat--tone-${tone}`, `sat--${direction}`, { 'sat--still': reducedMotion }]"
        viewBox="0 0 960 340"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        :aria-label="ariaLabel"
    >
        <defs>
            <radialGradient id="sat-nebula-a" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stop-color="#1b4b8f" stop-opacity="0.42" />
                <stop offset="1" stop-color="#1b4b8f" stop-opacity="0" />
            </radialGradient>
            <radialGradient id="sat-nebula-b" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stop-color="#7a3d1c" stop-opacity="0.32" />
                <stop offset="1" stop-color="#7a3d1c" stop-opacity="0" />
            </radialGradient>
            <radialGradient id="sat-remote-body" cx="0.34" cy="0.28" r="0.85">
                <stop offset="0" stop-color="#b9e1ff" />
                <stop offset="0.22" stop-color="#4f9bf0" />
                <stop offset="0.55" stop-color="#173f8c" />
                <stop offset="1" stop-color="#050c22" />
            </radialGradient>
            <radialGradient id="sat-local-body" cx="0.66" cy="0.26" r="0.86">
                <stop offset="0" stop-color="#ffe2b8" />
                <stop offset="0.24" stop-color="#ec9a52" />
                <stop offset="0.58" stop-color="#7a3416" />
                <stop offset="1" stop-color="#170704" />
            </radialGradient>
            <linearGradient id="sat-terminator" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0.45" stop-color="#000" stop-opacity="0" />
                <stop offset="1" stop-color="#000" stop-opacity="0.7" />
            </linearGradient>
            <linearGradient id="sat-terminator-r" x1="1" y1="0" x2="0" y2="1">
                <stop offset="0.45" stop-color="#000" stop-opacity="0" />
                <stop offset="1" stop-color="#000" stop-opacity="0.72" />
            </linearGradient>
            <linearGradient id="sat-foil" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#f6dd9c" />
                <stop offset="0.5" stop-color="#c8913c" />
                <stop offset="1" stop-color="#7b5520" />
            </linearGradient>
            <linearGradient id="sat-panel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#2c5aa8" />
                <stop offset="1" stop-color="#0f2453" />
            </linearGradient>
            <linearGradient id="sat-trail" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stop-color="currentColor" stop-opacity="0" />
                <stop offset="1" stop-color="currentColor" stop-opacity="0.85" />
            </linearGradient>
            <radialGradient id="sat-sweep" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 0) scale(150)">
                <stop offset="0" stop-color="currentColor" stop-opacity="0.32" />
                <stop offset="1" stop-color="currentColor" stop-opacity="0" />
            </radialGradient>
            <filter id="sat-glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" />
            </filter>
            <filter id="sat-soft" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="1.4" />
            </filter>
            <clipPath id="sat-remote-clip"><circle :cx="REMOTE.x" :cy="REMOTE.y" r="64" /></clipPath>
            <clipPath id="sat-local-clip"><circle :cx="LOCAL.x" :cy="LOCAL.y" r="50" /></clipPath>
        </defs>

        <!-- Deep space -->
        <g class="sat__nebula" aria-hidden="true">
            <ellipse cx="210" cy="140" rx="300" ry="170" fill="url(#sat-nebula-a)" />
            <ellipse cx="800" cy="120" rx="260" ry="150" fill="url(#sat-nebula-b)" />
        </g>
        <g class="sat__stars sat__stars--far" aria-hidden="true">
            <circle
                v-for="(star, index) in farStars"
                :key="`f${index}`"
                :cx="star.x"
                :cy="star.y"
                :r="star.r"
                :opacity="star.o * 0.7"
                :class="{ 'sat__twinkle': star.twinkle }"
                :style="{ animationDelay: star.delay }"
            />
        </g>
        <g class="sat__stars sat__stars--near" aria-hidden="true">
            <circle
                v-for="(star, index) in nearStars"
                :key="`n${index}`"
                :cx="star.x"
                :cy="star.y"
                :r="star.r"
                :opacity="star.o"
                :class="{ 'sat__twinkle': star.twinkle }"
                :style="{ animationDelay: star.delay }"
            />
        </g>

        <!-- Orbits -->
        <g class="sat__orbits" aria-hidden="true" fill="none">
            <ellipse :cx="ORBIT.cx" :cy="ORBIT.cy" rx="520" ry="268" class="sat__orbit sat__orbit--outer" />
            <ellipse :cx="ORBIT.cx" :cy="ORBIT.cy" :rx="ORBIT.rx" :ry="ORBIT.ry" class="sat__orbit sat__orbit--main" />
            <path :d="progressArc" class="sat__orbit sat__orbit--track" />
            <line
                v-for="(mark, index) in ticks"
                :key="`t${index}`"
                :x1="mark.x1"
                :y1="mark.y1"
                :x2="mark.x2"
                :y2="mark.y2"
                class="sat__tick"
                :class="{ 'sat__tick--major': mark.major }"
            />
            <g v-if="progressValue > 0">
                <path :d="progressArc" pathLength="100" class="sat__progress-glow" :style="{ strokeDasharray: `${progressValue * 100} 100` }" />
                <path :d="progressArc" pathLength="100" class="sat__progress" :style="{ strokeDasharray: `${progressValue * 100} 100` }" />
            </g>
        </g>

        <!-- Small satellites drifting on the other orbits (decor, behind the planets) -->
        <g ref="drifterA" class="sat__drifter" aria-hidden="true" transform="translate(480 150)">
            <rect x="-3" y="-1.2" width="6" height="2.4" rx="0.6" />
            <circle r="5" class="sat__drifter-halo" />
        </g>
        <g ref="drifterB" class="sat__drifter sat__drifter--far" aria-hidden="true" transform="translate(40 330)">
            <rect x="-2.4" y="-1" width="4.8" height="2" rx="0.5" />
        </g>

        <!-- Remote planet (left) -->
        <g class="sat__planet sat__planet--remote" aria-hidden="true">
            <path :d="`M ${REMOTE.x - 112} ${REMOTE.y - 6} A 112 22 -10 0 1 ${REMOTE.x + 112} ${REMOTE.y - 6}`" class="sat__ring sat__ring--back" transform="rotate(-10 150 270)" />
            <circle :cx="REMOTE.x" :cy="REMOTE.y" r="72" class="sat__atmo sat__atmo--remote" filter="url(#sat-glow)" />
            <circle :cx="REMOTE.x" :cy="REMOTE.y" r="64" fill="url(#sat-remote-body)" />
            <g clip-path="url(#sat-remote-clip)" class="sat__bands">
                <ellipse :cx="REMOTE.x - 8" :cy="REMOTE.y - 20" rx="90" ry="7" />
                <ellipse :cx="REMOTE.x + 6" :cy="REMOTE.y + 8" rx="90" ry="4" />
                <ellipse :cx="REMOTE.x" :cy="REMOTE.y + 30" rx="90" ry="9" />
            </g>
            <circle :cx="REMOTE.x" :cy="REMOTE.y" r="64" fill="url(#sat-terminator)" />
            <path :d="`M ${REMOTE.x - 112} ${REMOTE.y - 6} A 112 22 -10 0 0 ${REMOTE.x + 112} ${REMOTE.y - 6}`" class="sat__ring sat__ring--front" transform="rotate(-10 150 270)" />
            <!-- ground station -->
            <path d="M 172 210 L 178 194" class="sat__mast" />
            <path d="M 170 196 Q 180 184 190 192" class="sat__dish" />
            <circle :cx="REMOTE_ANTENNA.x" :cy="REMOTE_ANTENNA.y" r="2.6" class="sat__node" />
            <circle :cx="REMOTE_ANTENNA.x" :cy="REMOTE_ANTENNA.y" r="2.6" class="sat__ping" :class="{ 'sat__ping--on': phase === 'scanning' || (direction === 'down' && phase === 'running') }" />
        </g>

        <!-- Local planet (right) -->
        <g class="sat__planet sat__planet--local" aria-hidden="true">
            <circle :cx="LOCAL.x" :cy="LOCAL.y" r="58" class="sat__atmo sat__atmo--local" filter="url(#sat-glow)" />
            <circle :cx="LOCAL.x" :cy="LOCAL.y" r="50" fill="url(#sat-local-body)" />
            <g clip-path="url(#sat-local-clip)" class="sat__bands sat__bands--local">
                <ellipse :cx="LOCAL.x + 4" :cy="LOCAL.y - 14" rx="70" ry="5" />
                <ellipse :cx="LOCAL.x - 6" :cy="LOCAL.y + 16" rx="70" ry="7" />
            </g>
            <circle :cx="LOCAL.x" :cy="LOCAL.y" r="50" fill="url(#sat-terminator-r)" />
            <g class="sat__lights">
                <circle :cx="LOCAL.x - 26" :cy="LOCAL.y + 22" r="0.9" />
                <circle :cx="LOCAL.x - 18" :cy="LOCAL.y + 30" r="0.7" />
                <circle :cx="LOCAL.x - 32" :cy="LOCAL.y + 10" r="0.8" />
                <circle :cx="LOCAL.x - 10" :cy="LOCAL.y + 38" r="0.6" />
            </g>
            <circle :cx="LOCAL.x + 86" :cy="LOCAL.y - 58" r="7" class="sat__moon" />
            <!-- ground station -->
            <path d="M 794 228 L 789 211" class="sat__mast" />
            <path d="M 778 214 Q 788 200 799 208" class="sat__dish" />
            <circle :cx="LOCAL_ANTENNA.x" :cy="LOCAL_ANTENNA.y" r="2.6" class="sat__node" />
            <circle :cx="LOCAL_ANTENNA.x" :cy="LOCAL_ANTENNA.y" r="2.6" class="sat__ping sat__ping--late" :class="{ 'sat__ping--on': phase === 'scanning' || (direction === 'up' && phase === 'running') }" />
            <circle :cx="LOCAL.x" :cy="LOCAL.y" r="50" class="sat__arrival" :class="{ 'sat__arrival--on': phase === 'complete' && direction === 'down' }" />
            <circle :cx="REMOTE.x" :cy="REMOTE.y" r="64" class="sat__arrival" :class="{ 'sat__arrival--on': phase === 'complete' && direction === 'up' }" />
        </g>

        <!-- Radar sweep while the preflight runs -->
        <g v-if="phase === 'scanning'" class="sat__radar" aria-hidden="true" :transform="`translate(${SAT.x} ${SAT.y})`">
            <circle r="46" class="sat__radar-ring" />
            <circle r="92" class="sat__radar-ring" />
            <circle r="138" class="sat__radar-ring sat__radar-ring--faint" />
            <g class="sat__sweep">
                <path d="M 0 0 L 150 0 A 150 150 0 0 1 106 106 Z" fill="url(#sat-sweep)" />
                <line x1="0" y1="0" x2="150" y2="0" class="sat__sweep-edge" />
            </g>
        </g>

        <!-- Beams -->
        <g class="sat__beams" aria-hidden="true" fill="none">
            <path :d="hop1Path" class="sat__beam-halo" filter="url(#sat-glow)" />
            <path :d="hop2Path" class="sat__beam-halo" filter="url(#sat-glow)" />
            <path :d="hop1Path" class="sat__beam" />
            <path :d="hop2Path" class="sat__beam" />
        </g>

        <!-- Interference flares for foreseen conflicts -->
        <g v-for="(flare, index) in conflictFlares" :key="`c${index}`" class="sat__flare" aria-hidden="true" :transform="`translate(${flare.at.x} ${flare.at.y})`">
            <g class="sat__flare-inner" :style="{ animationDelay: flare.delay }">
                <circle r="11" class="sat__flare-halo" filter="url(#sat-soft)" />
                <path d="M 0 -9 L 1.6 -1.6 L 9 0 L 1.6 1.6 L 0 9 L -1.6 1.6 L -9 0 L -1.6 -1.6 Z" class="sat__flare-star" />
            </g>
        </g>

        <!-- Packets (animated pool) -->
        <g v-if="!reducedMotion" class="sat__packets" aria-hidden="true">
            <g v-for="index in POOL" :key="`p${index}`" ref="packetEls" opacity="0">
                <ellipse cx="-8" cy="0" rx="9" ry="1.5" fill="url(#sat-trail)" />
                <circle r="5" class="sat__packet-halo" />
                <circle r="1.9" class="sat__packet-core" />
            </g>
        </g>
        <g v-else class="sat__packets" aria-hidden="true">
            <g v-for="(packet, index) in staticPackets" :key="`s${index}`" :transform="`translate(${packet.p.x} ${packet.p.y}) rotate(${packet.angle})`">
                <circle r="4.5" class="sat__packet-halo" />
                <path d="M -3 -3.4 L 2.4 0 L -3 3.4" class="sat__chevron" />
            </g>
        </g>

        <!-- Relay satellite -->
        <g class="sat__relay" aria-hidden="true" :transform="`translate(${SAT.x} ${SAT.y})`">
            <g class="sat__relay-body">
                <circle r="24" class="sat__relay-glow" filter="url(#sat-glow)" />
                <line x1="-34" y1="0" x2="34" y2="0" class="sat__strut" />
                <g class="sat__panel">
                    <rect x="-64" y="-7" width="32" height="14" rx="1" fill="url(#sat-panel)" />
                    <path d="M -56 -7 V 7 M -48 -7 V 7 M -40 -7 V 7 M -64 0 H -32" class="sat__panel-grid" />
                </g>
                <g class="sat__panel">
                    <rect x="32" y="-7" width="32" height="14" rx="1" fill="url(#sat-panel)" />
                    <path d="M 40 -7 V 7 M 48 -7 V 7 M 56 -7 V 7 M 32 0 H 64" class="sat__panel-grid" />
                </g>
                <rect x="-10" y="-9" width="20" height="17" rx="2" fill="url(#sat-foil)" />
                <path d="M -10 -2 H 10 M -3 -9 V 8" class="sat__foil-lines" />
                <path d="M -7 8 Q 0 19 7 8" class="sat__relay-dish" />
                <line x1="0" y1="-9" x2="0" y2="-17" class="sat__strut" />
                <circle cx="0" cy="-18" r="1.8" class="sat__beacon" />
            </g>
            <!-- broken link marker -->
            <g v-if="phase === 'blocked' || phase === 'failed'" class="sat__break">
                <circle r="30" class="sat__break-ring" />
                <path d="M -21 21 L 21 -21" class="sat__break-slash" />
            </g>
        </g>
    </svg>
</template>

<style scoped>
.sat {
    --sat-signal: #8be9ff;
    --sat-warn: #ffbf5a;
    --sat-bad: #ff5c6c;
    --sat-good: #57f2a8;
    --sat-beam: var(--sat-signal);
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
    color: var(--sat-beam);
}
.sat--tone-good { --sat-beam: var(--sat-good); }
.sat--tone-warn { --sat-beam: var(--sat-warn); }
.sat--tone-bad { --sat-beam: var(--sat-bad); }

/* Space */
.sat__stars circle { fill: #dfe9ff; }
.sat__stars--far { animation: sat-drift 60s ease-in-out infinite alternate; }
.sat__stars--near { animation: sat-drift 38s ease-in-out infinite alternate-reverse; }
.sat__twinkle { animation: sat-twinkle 5.5s ease-in-out infinite; }
@keyframes sat-drift { from { transform: translateX(-10px); } to { transform: translateX(14px); } }
@keyframes sat-twinkle { 0%, 100% { opacity: 0.2; } 50% { opacity: 1; } }

/* Orbits + progress */
.sat__orbit { stroke: rgb(150 180 235 / 0.1); stroke-width: 1; }
.sat__orbit--main { stroke: rgb(150 180 235 / 0.2); stroke-dasharray: 2 5; }
.sat__orbit--outer { stroke: rgb(150 180 235 / 0.06); }
.sat__orbit--track { stroke: rgb(150 180 235 / 0.16); stroke-width: 2; }
.sat__tick { stroke: rgb(170 195 240 / 0.22); stroke-width: 1; }
.sat__tick--major { stroke: rgb(190 210 250 / 0.5); }
.sat__progress, .sat__progress-glow { fill: none; stroke: var(--sat-beam); stroke-linecap: round; transition: stroke-dasharray 900ms cubic-bezier(0.22, 1, 0.36, 1), stroke 600ms ease; }
.sat__progress { stroke-width: 2; opacity: 0.9; }
.sat__progress-glow { stroke-width: 7; opacity: 0.12; filter: blur(3px); }

.sat__drifter rect { fill: #c9d6ee; opacity: 0.8; }
.sat__drifter-halo { fill: none; stroke: rgb(200 220 255 / 0.18); }
.sat__drifter--far rect { opacity: 0.45; }

/* Planets */
.sat__atmo { fill: none; stroke-width: 10; opacity: 0.55; }
.sat__atmo--remote { stroke: #3d8bff; }
.sat__atmo--local { stroke: #ff9a4a; opacity: 0.45; }
.sat__bands ellipse { fill: #bfe0ff; opacity: 0.08; }
.sat__bands--local ellipse { fill: #ffd2a1; opacity: 0.1; }
.sat__ring { fill: none; stroke: rgb(170 205 255 / 0.55); stroke-width: 2.2; }
.sat__ring--back { stroke: rgb(170 205 255 / 0.22); }
.sat__lights circle { fill: #ffd27a; opacity: 0.85; }
.sat__moon { fill: #8f8a86; opacity: 0.55; }
.sat__mast { stroke: #c8d3e6; stroke-width: 1.6; stroke-linecap: round; }
.sat__dish { fill: none; stroke: #e5ecf8; stroke-width: 2; stroke-linecap: round; }
.sat__node { fill: var(--sat-beam); filter: drop-shadow(0 0 4px var(--sat-beam)); }
.sat__ping { fill: none; stroke: var(--sat-beam); stroke-width: 1.2; opacity: 0; transform-box: fill-box; transform-origin: center; }
.sat__ping--on { animation: sat-ping 2.4s cubic-bezier(0.2, 0.7, 0.3, 1) infinite; }
.sat__ping--late { animation-delay: 1.2s; }
@keyframes sat-ping { 0% { transform: scale(1); opacity: 0.9; } 100% { transform: scale(9); opacity: 0; } }
.sat__arrival { fill: none; stroke: var(--sat-good); stroke-width: 1.5; opacity: 0; transform-box: fill-box; transform-origin: center; }
.sat__arrival--on { animation: sat-arrival 4.5s ease-out infinite; }
@keyframes sat-arrival { 0% { transform: scale(1); opacity: 0.7; } 70%, 100% { transform: scale(1.9); opacity: 0; } }

/* Radar */
.sat__radar { color: var(--sat-signal); }
.sat__radar-ring { fill: none; stroke: rgb(139 233 255 / 0.18); stroke-dasharray: 1 4; }
.sat__radar-ring--faint { stroke: rgb(139 233 255 / 0.08); }
.sat__sweep { animation: sat-spin 3.2s linear infinite; transform-origin: 0 0; }
.sat__sweep-edge { stroke: rgb(139 233 255 / 0.55); stroke-width: 1; }
@keyframes sat-spin { to { transform: rotate(360deg); } }

/* Beams */
.sat__beam { stroke: var(--sat-beam); stroke-width: 1.3; opacity: 0.85; transition: stroke 500ms ease, opacity 500ms ease; }
.sat__beam-halo { stroke: var(--sat-beam); stroke-width: 7; opacity: 0.16; transition: stroke 500ms ease; }
.sat--scanning .sat__beam { stroke-dasharray: 3 9; opacity: 0.45; animation: sat-seek 1.4s linear infinite; }
.sat--scanning .sat__beam-halo { opacity: 0.05; }
.sat--down.sat--scanning .sat__beam { animation-direction: normal; }
.sat--up.sat--scanning .sat__beam { animation-direction: reverse; }
@keyframes sat-seek { to { stroke-dashoffset: -24; } }
.sat--blocked .sat__beam { stroke-dasharray: 10 8; opacity: 0.55; }
.sat--blocked .sat__beam-halo { opacity: 0.06; }
.sat--failed .sat__beam { stroke-dasharray: 14 6 3 9; animation: sat-flicker 1.9s steps(1, end) infinite; }
.sat--failed .sat__beam-halo { animation: sat-flicker 1.9s steps(1, end) infinite; }
@keyframes sat-flicker { 0% { opacity: 0.85; } 8% { opacity: 0.1; } 12% { opacity: 0.7; } 30% { opacity: 0.2; } 34% { opacity: 0.8; } 61% { opacity: 0.05; } 66% { opacity: 0.6; } 100% { opacity: 0.4; } }
.sat--stalled .sat__beam { animation: sat-breathe 2.8s ease-in-out infinite; }
.sat--complete .sat__beam { opacity: 1; }
.sat--complete .sat__beam-halo { opacity: 0.24; }
@keyframes sat-breathe { 0%, 100% { opacity: 0.85; } 50% { opacity: 0.3; } }

/* Flares */
.sat__flare-inner { animation: sat-flare 2.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.sat__flare-halo { fill: #ff7b54; opacity: 0.45; }
.sat__flare-star { fill: #ffd27a; }
@keyframes sat-flare { 0%, 100% { opacity: 0.35; transform: scale(0.7) rotate(0deg); } 45% { opacity: 1; transform: scale(1.15) rotate(20deg); } 55% { opacity: 0.6; } }

/* Packets */
.sat__packets { color: var(--sat-beam); }
.sat__packet-halo { fill: var(--sat-beam); opacity: 0.22; }
.sat__packet-core { fill: #f4fdff; }
.sat__chevron { fill: none; stroke: #f4fdff; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }

/* Satellite */
.sat__relay-body { animation: sat-sway 7s ease-in-out infinite; transform-origin: 0 0; }
@keyframes sat-sway { 0%, 100% { transform: rotate(-2.5deg) translateY(-1.5px); } 50% { transform: rotate(2.5deg) translateY(1.5px); } }
.sat__relay-glow { fill: var(--sat-beam); opacity: 0.16; }
.sat__strut { stroke: #b9c4d8; stroke-width: 1.4; }
.sat__panel-grid { stroke: rgb(140 180 255 / 0.55); stroke-width: 0.7; fill: none; }
.sat__foil-lines { stroke: rgb(90 60 20 / 0.45); stroke-width: 0.8; fill: none; }
.sat__relay-dish { fill: none; stroke: #e9eef7; stroke-width: 1.8; stroke-linecap: round; }
.sat__beacon { fill: var(--sat-beam); animation: sat-blink 1.6s steps(2, jump-none) infinite; }
@keyframes sat-blink { 0% { opacity: 1; } 100% { opacity: 0.15; } }
.sat__break-ring { fill: none; stroke: var(--sat-bad); stroke-width: 1.5; stroke-dasharray: 3 4; }
.sat__break-slash { stroke: var(--sat-bad); stroke-width: 2.4; stroke-linecap: round; }

/* Reduced motion: a still, informative frame. */
.sat--still *,
.sat--still { animation: none !important; transition: none !important; }
@media (prefers-reduced-motion: reduce) {
    .sat *, .sat { animation: none !important; transition: none !important; }
    .sat__ping--on { opacity: 0.6; transform: scale(3); }
    .sat__arrival--on { opacity: 0.5; transform: scale(1.25); }
}
</style>
