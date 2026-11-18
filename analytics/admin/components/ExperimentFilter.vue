<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId } from "vue";
import ExperimentComparison from "./ExperimentComparison.vue";
import type { AnalyticsState } from "../composables/useAnalyticsState";
import { errorMessage } from "../composables/useAnalyticsApi";

const props = defineProps<{ state: AnalyticsState }>();
const experiments = ref<Array<{ id: string; name: string; path: string; locale: string; active: boolean; siteId?: string }>>([]);
const error = ref("");
const fieldId = useId();
let latestRequest = 0;
async function loadExperiments() {
  const request = ++latestRequest;
  error.value = "";
  try {
    const result = await $fetch<{ experiments: typeof experiments.value }>("/api/content/experiment-registry");
    if (request !== latestRequest) return;
    experiments.value = (result.experiments ?? []).filter(item => !item.siteId || item.siteId === props.state.siteId.value);
  } catch (err: any) {
    if (request !== latestRequest) return;
    experiments.value = [];
    // Apps can use Analytics without installing Content.
    if ((err?.response?.status ?? err?.statusCode) !== 404) error.value = errorMessage(err);
  }
}
onMounted(() => {
  void loadExperiments();
  window.addEventListener("focus", loadExperiments);
});
onBeforeUnmount(() => window.removeEventListener("focus", loadExperiments));
</script>

<template>
  <section v-if="experiments.some(run => run.active)" class="cfa-experiment-filter" :aria-labelledby="fieldId + '-heading'">
    <div class="traffic-row">
      <h2 :id="fieldId + '-heading'">A/B testing</h2>
      <div class="traffic-tabs" role="radiogroup" aria-label="Traffic source">
        <label>
          <input v-model="state.experiment.value" type="radio" :name="fieldId" value="" />
          <span>All traffic</span>
        </label>
        <label v-for="item in experiments" :key="item.id" :title="item.path + ' (' + item.locale + ')'">
          <input v-model="state.experiment.value" type="radio" :name="fieldId" :value="item.id" />
          <span>{{ item.name }}<small v-if="experiments.filter(run => run.name === item.name).length > 1"> · {{ item.path }} ({{ item.locale }})</small><small v-if="!item.active"> · Stopped</small></span>
        </label>
      </div>
      <template v-if="state.experiment.value">
        <label :for="fieldId + '-arm'">Variant</label>
        <select :id="fieldId + '-arm'" v-model="state.arm.value" class="cfa-select">
          <option value="">A and B</option>
          <option value="A">A</option>
          <option value="B">B</option>
        </select>
      </template>
    </div>
    <ExperimentComparison :state="state" :experiments="experiments" />
  </section>
  <p v-if="error" class="cfa-error">Could not load scenarios. {{ error }}</p>
</template>

<style scoped>
.cfa-experiment-filter { margin-bottom: 1rem; border: 1px solid var(--cfa-border, #d5dbe3); border-radius: .6rem; }
.traffic-row { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem .75rem; padding: .55rem .8rem; }
h2 { margin: 0; font-size: .95rem; font-weight: 700; }
.traffic-tabs { display: flex; gap: .2rem; flex-wrap: wrap; min-width: 0; }
.traffic-tabs label { position: relative; max-width: 100%; }
.traffic-tabs input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.traffic-tabs span { display: block; cursor: pointer; border: 1px solid transparent; border-radius: .35rem; padding: .28rem .55rem; font-size: .86rem; overflow-wrap: anywhere; }
.traffic-tabs :checked + span { background: #204dbe; color: white; font-weight: 600; }
.traffic-tabs :focus-visible + span { outline: 2px solid currentColor; outline-offset: 2px; box-shadow: 0 0 0 4px #4880d9; }
.traffic-tabs label:hover span { border-color: currentColor; }
select { max-width: 100%; }
</style>
