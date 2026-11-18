<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { AnalyticsState } from "../composables/useAnalyticsState";
import { errorMessage } from "../composables/useAnalyticsApi";

const props = defineProps<{
  state: AnalyticsState;
  experiments: { id: string; name: string; path: string; locale: string; active: boolean }[];
}>();
const open = ref(false);
const selected = ref<string[]>([]);
const goal = ref("");
const cells = ref<{ variants: string; exposed: number; converted: number }[]>([]);
const error = ref("");
const loading = ref(false);
const scenarios = computed(() => selected.value.flatMap(id => props.experiments.filter(item => item.id === id)));
const query = computed(() => {
  if (!open.value || scenarios.value.length < 2) return null;
  const { range, from, to, filters } = props.state.params.value;
  return { runs: scenarios.value.map(s => s.id).join(","), goal: goal.value || undefined, range, from, to, filters };
});

watch(query, async (params, _, cleanup) => {
  let current = true;
  cleanup(() => { current = false; });
  cells.value = [];
  error.value = "";
  loading.value = !!params;
  if (!params) return;
  try {
    const result = await $fetch<{ combinations: typeof cells.value }>("/api/analytics/admin/site/experiment-comparison", { query: params });
    if (current) cells.value = result.combinations;
  } catch (cause) {
    if (current) error.value = errorMessage(cause);
  } finally {
    if (current) loading.value = false;
  }
});
</script>

<template>
  <details class="comparison" @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>Compare scenarios</summary>
    <div class="comparison-body">
      <p>Choose two or three tests. Each row counts browsers that saw every version in that combination during the selected period.</p>
      <p v-if="experiments.length < 2">Create a second scenario in the workbench to compare tests.</p>
      <fieldset>
        <legend>Scenarios to compare</legend>
        <label v-for="item in experiments" :key="item.id">
          <input v-model="selected" type="checkbox" :value="item.id" :disabled="selected.length >= 3 && !selected.includes(item.id)" />
          {{ item.name }} · {{ item.path }} ({{ item.locale }}){{ item.active ? "" : " · Stopped" }}
        </label>
      </fieldset>
      <label>Shared conversion goal
        <select v-model="goal" class="cfa-select">
          <option value="">Show visitors only</option>
          <option v-for="item in state.site.value?.goals" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </label>
      <p v-if="loading" role="status">Loading combinations…</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-if="cells.length" class="table-scroll">
        <table>
          <caption>Visitors by combination{{ goal ? " and conversions after all exposures" : "" }}</caption>
          <thead><tr><th v-for="item in scenarios" :key="item.id" scope="col">{{ item.name }} <small>{{ item.path }} ({{ item.locale }})</small></th>
            <th scope="col">Visitors</th><th v-if="goal" scope="col">Converted</th><th v-if="goal" scope="col">Rate</th>
          </tr></thead>
          <tbody><tr v-for="cell in cells" :key="cell.variants">
            <td v-for="(arm, index) in cell.variants" :key="index">{{ arm }}</td>
            <td>{{ cell.exposed }}</td><td v-if="goal">{{ cell.converted }}</td>
            <td v-if="goal">{{ cell.exposed ? (100 * cell.converted / cell.exposed).toFixed(1) + "%" : "—" }}</td>
          </tr></tbody>
        </table>
      </div>
    </div>
  </details>
</template>

<style scoped>
.comparison { border-top: 1px solid var(--cfa-border, #d5dbe3); }
.comparison-body { padding: 0 .8rem .8rem; min-width: 0; }
summary { display: flex; align-items: center; justify-content: space-between; padding: .5rem .8rem; cursor: pointer; font-size: .86rem; font-weight: 600; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary::after { content: ""; width: .45rem; height: .45rem; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
details[open] > summary::after { transform: rotate(225deg); }
p, fieldset { margin: .75rem 0; }
fieldset { display: grid; gap: .4rem; min-width: 0; }
legend, caption { font-weight: 600; }
select { max-width: 100%; }
.table-scroll { overflow-x: auto; margin-top: 1rem; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
caption { text-align: left; }
td, th { padding: .55rem; border-bottom: 1px solid color-mix(in srgb, currentColor 20%, transparent); text-align: left; }
small { display: block; font-weight: normal; }
</style>
