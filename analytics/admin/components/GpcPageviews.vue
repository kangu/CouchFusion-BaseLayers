<script setup lang="ts">
import { formatNumber } from "../utils/format";

defineProps<{ count?: number | null; today?: boolean }>();
</script>

<template>
  <span v-if="count !== undefined" class="cfa-small cfa-muted cfa-gpc">
    <template v-if="count === null">Anonymous pageview count unavailable</template>
    <template v-else>
      <strong>{{ formatNumber(count) }} anonymous {{ count === 1 ? "pageview" : "pageviews" }}{{ today ? " today" : "" }}</strong>
      with Global Privacy Control, counted separately from the totals below.
    </template>
  </span>
</template>

<style scoped>
.cfa-gpc strong { color: var(--cfa-text); font-variant-numeric: tabular-nums; }
</style>
