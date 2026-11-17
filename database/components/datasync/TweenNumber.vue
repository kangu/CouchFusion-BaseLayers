<script setup lang="ts">
/**
 * A number that glides to its new value (ease-out) instead of jumping.
 * Jumps straight to the value when the user prefers reduced motion.
 */
const props = withDefaults(
    defineProps<{
        value: number;
        duration?: number;
        decimals?: number;
    }>(),
    { duration: 700, decimals: 0 },
);

const shown = ref(props.value);
let frame = 0;

const prefersReducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

watch(
    () => props.value,
    (next) => {
        if (typeof window === "undefined" || prefersReducedMotion() || !Number.isFinite(next)) {
            shown.value = next;
            return;
        }
        cancelAnimationFrame(frame);
        const from = shown.value;
        const started = performance.now();
        const step = (time: number) => {
            const t = Math.min(1, (time - started) / props.duration);
            const eased = 1 - Math.pow(1 - t, 3);
            shown.value = from + (next - from) * eased;
            if (t < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
    },
);

onBeforeUnmount(() => cancelAnimationFrame(frame));

const text = computed(() =>
    shown.value.toLocaleString("en-US", {
        minimumFractionDigits: props.decimals,
        maximumFractionDigits: props.decimals,
    }),
);
</script>

<template>
    <span class="tween-number">{{ text }}</span>
</template>

<style scoped>
.tween-number {
    font-variant-numeric: tabular-nums;
}
</style>
