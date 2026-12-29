<script setup lang="ts">
/**
 * Main dashboard body: KPIs, chart, and dimension panels. Shared by the admin
 * overview and the public share page.
 */
import { ref, watch } from "vue";
import type { AnalyticsApi } from "../composables/useAnalyticsApi";
import { errorMessage } from "../composables/useAnalyticsApi";
import type { AnalyticsState } from "../composables/useAnalyticsState";
import { useVisibleRefresh } from "../composables/useVisibleRefresh";
import GpcPageviews from "./GpcPageviews.vue";
import KpiCards from "./KpiCards.vue";
import MetricPanel from "./MetricPanel.vue";
import TimeChart from "./TimeChart.vue";
import WorldMap from "./WorldMap.vue";

// props
const props = defineProps<{
  api: AnalyticsApi;
  state: AnalyticsState;
}>();

// local data
const overview = ref<any>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const checkedAt = ref("");
const refreshKey = ref(0);

const PANELS = [
  { title: "Pages", tabs: [{ dim: "page", label: "Top pages" }, { dim: "entry", label: "Entry" }, { dim: "exit", label: "Exit" }, { dim: "title", label: "Titles" }, { dim: "host", label: "Hosts" }] },
  { title: "Sources", tabs: [{ dim: "referrer", label: "Referrers" }, { dim: "channel", label: "Channels" }, { dim: "utm_source", label: "UTM source" }, { dim: "utm_medium", label: "Medium" }, { dim: "utm_campaign", label: "Campaign" }, { dim: "utm_term", label: "Term" }, { dim: "utm_content", label: "Content" }] },
  { title: "Location", tabs: [{ dim: "country", label: "Countries" }, { dim: "region", label: "Regions" }, { dim: "city", label: "Cities" }, { dim: "language", label: "Languages" }] },
  { title: "Environment", tabs: [{ dim: "browser", label: "Browsers" }, { dim: "os", label: "OS" }, { dim: "device", label: "Devices" }, { dim: "screen", label: "Screens" }] },
  { title: "Events", tabs: [{ dim: "event", label: "Events" }, { dim: "prop", label: "Properties" }, { dim: "tag", label: "Tags" }] },
];

// local page api
let loadSequence = 0;
const load = async (refresh = false) => {
  if (!props.state.siteId.value) return;
  const sequence = ++loadSequence;
  loading.value = true;
  if (!refresh) {
    overview.value = null;
    checkedAt.value = "";
  }
  error.value = null;
  try {
    const result = await props.api.get(`site/overview`, {
      ...props.state.params.value,
      compare: props.state.compare.value ? "1" : undefined,
    });
    if (sequence === loadSequence) {
      overview.value = result;
      checkedAt.value = new Date().toLocaleTimeString();
    }
  } catch (err) {
    if (sequence === loadSequence) error.value = errorMessage(err);
  } finally {
    if (sequence === loadSequence) loading.value = false;
  }
};

// Refresh the existing panels in place so their tabs, searches and map zoom survive.
const refresh = () => {
  if (loading.value || !props.state.siteId.value) return;
  refreshKey.value++;
  void load(true);
};
if (!props.api.readonly) useVisibleRefresh(refresh, 30_000);

// watchers
watch(
  () => [props.state.siteId.value, props.state.params.value, props.state.compare.value],
  () => void load(),
  { immediate: true, deep: true },
);
</script>

<template>
  <div>
    <div v-if="!api.readonly" class="cfa-row cfa-small cfa-muted cfa-refresh">
      <GpcPageviews :count="overview?.gpcPageviews" />
      <div class="cfa-row cfa-refresh-actions">
        <span v-if="checkedAt">Last checked {{ checkedAt }} · Every 30 s</span>
        <button type="button" class="cfa-btn cfa-btn-sm" :disabled="loading" @click="refresh">
          {{ loading ? "Checking…" : "Refresh" }}
        </button>
      </div>
    </div>
    <p v-if="error" class="cfa-error">{{ error }}</p>
    <section v-if="state.experiment.value" class="cfa-card" style="margin-bottom: 16px">
      <div class="experiment-heading">
        <h2>Variant comparison</h2>
        <button class="cfa-btn" type="button" @click="state.experiment.value = ''">Show all traffic</button>
      </div>
      <template v-if="overview?.experiment">
        <p v-if="overview.experiment.goal">Goal · {{ overview.experiment.goal.name }}</p>
        <table class="cfa-table">
          <thead>
            <tr>
              <th>Variant</th><th class="cfa-num">Exposed browsers</th>
              <template v-if="overview.experiment.goal"><th class="cfa-num">Converted browsers</th><th class="cfa-num">Conversion rate</th></template>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in overview.experiment.arms" :key="row.arm">
              <th scope="row">{{ row.arm }}</th><td class="cfa-num">{{ row.exposed.toLocaleString() }}</td>
              <template v-if="overview.experiment.goal">
                <td class="cfa-num">{{ row.converted.toLocaleString() }}</td>
                <td class="cfa-num">{{ row.exposed ? ((row.converted / row.exposed) * 100).toFixed(1) + "%" : "—" }}</td>
              </template>
            </tr>
          </tbody>
        </table>
        <p class="cfa-small cfa-muted">Each browser counts once per variant. Counts include exposures in this period and subsequent activity through the earlier of period end or seven days after assignment.</p>
      </template>
    </section>
    <KpiCards :totals="overview?.totals ?? null" :previous="overview?.previous?.totals ?? null" :revenue="overview?.revenue" />
    <section class="cfa-card" style="margin-bottom: 16px">
      <TimeChart
        v-if="overview"
        :series="overview.series"
        :previous="overview.previous?.series ?? null"
        :grain="overview.range.grain"
      />
      <div v-else-if="loading" class="cfa-empty">Loading…</div>
    </section>
    <WorldMap :api="api" :state="state" :refresh-key="refreshKey" />
    <div class="cfa-grid cfa-grid-2">
      <MetricPanel v-for="panel in PANELS" :key="panel.title" :api="api" :state="state" :title="panel.title" :tabs="panel.tabs" :refresh-key="refreshKey" />
    </div>
  </div>
</template>

<style scoped>
.cfa-refresh { margin-bottom: 12px; font-variant-numeric: tabular-nums; }
.cfa-refresh-actions { margin-left: auto; }
.experiment-heading { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; }
</style>
