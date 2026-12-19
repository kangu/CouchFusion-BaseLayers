<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AnalyticsFrame from "../components/AnalyticsFrame.vue";
import AnalyticsToolbar from "../components/AnalyticsToolbar.vue";
import SiteGate from "../components/SiteGate.vue";
import TimeChart from "../components/TimeChart.vue";
import { createAnalyticsApi, errorMessage } from "../composables/useAnalyticsApi";
import { useAnalyticsState } from "../composables/useAnalyticsState";
import { DIMENSION_LABELS } from "../utils/format";
import type { getPages } from "../../server/engine/query";

definePageMeta({ middleware: ["auth", "role-auth"], authAllowedRoles: ["admin", "analytics_viewer"] });
useHead({ title: "Pages · Analytics" });

const api = createAnalyticsApi("/api/analytics/admin");
const state = useAnalyticsState(api, true);
const route = useRoute();
const router = useRouter();
const search = computed(() => typeof route.query.q === "string" ? route.query.q : "");
const match = computed(() => ["exact", "prefix"].includes(String(route.query.match)) ? String(route.query.match) : "contains");
const sort = computed(() => ["visitors", "path"].includes(String(route.query.sort)) ? String(route.query.sort) : "views");
const draft = ref("");
const draftMatch = ref("");
watch([search, match], () => { draft.value = search.value; draftMatch.value = match.value; }, { immediate: true });

function pathQuery(q: string, mode: string) {
  return { ...route.query, q: q || undefined, match: q && mode !== "contains" ? mode : undefined };
}

const trafficDimension = ref("host");
const trafficValue = ref("");
const dimensions = ["host", "title", "tag", "channel", "referrer", "device", "browser", "country", "utm_campaign"];
function addTrafficFilter() {
  const value = trafficValue.value.trim();
  if (!value) return;
  state.addFilter({ dim: trafficDimension.value, op: "contains", value });
  trafficValue.value = "";
}

const limit = 25;
const offset = ref(0);
type PagesReport = Awaited<ReturnType<typeof getPages>>;
const result = ref<PagesReport | null>(null);
const loading = ref(false);
const error = ref("");
const criteria = computed(() => JSON.stringify([state.params.value, search.value, match.value, sort.value]));
watch(criteria, () => { offset.value = 0; }, { flush: "sync" });
watch([state.siteId, criteria, offset], async ([site], _, onCleanup) => {
  if (!site) return;
  let current = true;
  onCleanup(() => { current = false; });
  loading.value = true;
  error.value = "";
  try {
    const report = await api.get<PagesReport>("site/pages", {
      ...state.params.value, search: search.value, match: match.value, sort: sort.value, offset: offset.value, limit,
    });
    if (current) result.value = report;
  } catch (err) {
    if (current) { error.value = errorMessage(err); result.value = null; }
  } finally {
    if (current) loading.value = false;
  }
}, { immediate: true });

function changeSort(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  void router.replace({ query: { ...route.query, sort: value === "views" ? undefined : value } });
}
</script>

<template>
  <AnalyticsFrame title="Pages" subtitle="Visited paths and their traffic over time">
    <SiteGate :state="state">
      <AnalyticsToolbar :state="state" :show-compare="false" />
      <section class="cfa-card cfa-page-report">
        <form class="page-controls" @submit.prevent="router.push({ query: pathQuery(draft.trim(), draftMatch) })">
          <label>Path match
            <select v-model="draftMatch" class="cfa-select">
              <option value="contains">Contains</option><option value="prefix">Starts with</option><option value="exact">Exact path</option>
            </select>
          </label>
          <label class="page-search">Page path
            <input v-model="draft" class="cfa-input" type="search" placeholder="Search paths" />
          </label>
          <button type="submit" class="cfa-btn">Apply</button>
          <NuxtLink v-if="search" class="cfa-btn" :to="{ query: pathQuery('', 'contains') }">Clear search</NuxtLink>
        </form>
        <details class="traffic-filters">
          <summary>Filter by traffic</summary>
          <form class="page-controls" @submit.prevent="addTrafficFilter">
            <label>Traffic dimension
              <select v-model="trafficDimension" class="cfa-select">
                <option v-for="dim in dimensions" :key="dim" :value="dim">{{ DIMENSION_LABELS[dim] }}</option>
              </select>
            </label>
            <label class="page-search">Contains
              <input v-model="trafficValue" class="cfa-input" maxlength="300" required />
            </label>
            <button type="submit" class="cfa-btn">Add filter</button>
          </form>
        </details>
        <p v-if="error" class="cfa-error" role="alert">{{ error }}</p>
        <p v-else-if="loading" class="cfa-muted" role="status">Loading pages…</p>
        <template v-else-if="result">
          <p v-if="result.unidentifiedViews" class="cfa-muted">{{ result.unidentifiedViews.toLocaleString() }} views in this period have no individual path in the retained data.</p>
          <div class="page-summary">
            <h2>{{ result.total.toLocaleString() }} {{ result.total === 1 ? 'page' : 'pages' }} · {{ result.views.toLocaleString() }} {{ result.views === 1 ? 'view' : 'views' }}</h2>
            <label>Sort by
              <select class="cfa-select" :value="sort" @change="changeSort">
                <option value="views">Most views</option><option value="visitors">Most visitors</option><option value="path">Path A–Z</option>
              </select>
            </label>
          </div>
          <TimeChart v-if="result.series.length" :series="result.series" :grain="result.grain" />
          <p v-if="!result.total" class="cfa-empty">{{ search ? 'No pages match this path filter.' : 'No page visits in this period.' }}</p>
          <template v-else>
            <div class="cfa-scroll-x">
              <table class="cfa-table" aria-label="Visited pages">
                <thead><tr><th scope="col">Page path</th><th scope="col" class="cfa-num" title="Green bars show each path’s share of views in this report">Views</th><th scope="col" class="cfa-num">Visitors</th></tr></thead>
                <tbody>
                  <tr v-for="row in result.rows" :key="row.path">
                    <td class="page-path">
                      <span v-if="row.views > 0 && result.views > 0" class="page-views-bar" aria-hidden="true"
                        :style="{ inlineSize: (100 * row.views / result.views) + '%' }" />
                      <NuxtLink :to="{ query: pathQuery(row.path, 'exact') }" :aria-label="'Traffic history for ' + row.path">{{ row.path }}</NuxtLink>
                    </td>
                    <td class="cfa-num">{{ row.views.toLocaleString() }}</td><td class="cfa-num">{{ row.visitors.toLocaleString() }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <nav v-if="result.total > limit" class="page-pagination" aria-label="Pages report pagination">
              <button class="cfa-btn" :disabled="!result.offset" @click="offset = Math.max(0, result.offset - limit)">Previous</button>
              <span>{{ result.offset + 1 }}–{{ result.offset + result.rows.length }} of {{ result.total.toLocaleString() }}</span>
              <button class="cfa-btn" :disabled="result.offset + limit >= result.total" @click="offset = result.offset + limit">Next</button>
            </nav>
          </template>
        </template>
      </section>
    </SiteGate>
  </AnalyticsFrame>
</template>

<style scoped>
.cfa-page-report { min-width: 0; }
.page-controls, .page-summary, .page-pagination { display: flex; align-items: end; flex-wrap: wrap; gap: .75rem; }
.page-controls label { display: grid; gap: .35rem; min-width: 0; }
.traffic-filters { margin-top: .75rem; }
.traffic-filters summary { cursor: pointer; }
.traffic-filters form { margin-top: .5rem; }
.page-search { flex: 1 1 16rem; }
.page-summary { justify-content: space-between; align-items: center; margin: 1.25rem 0 .75rem; }
.page-summary h2 { margin: 0; }
.page-summary select { margin-inline-start: .4rem; }
.page-path { position: relative; overflow-wrap: anywhere; width: 100%; }
.page-path a { position: relative; }
.page-views-bar {
  position: absolute;
  inset-inline-start: 0;
  inset-block: 3px;
  min-inline-size: 1px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--cfa-good) 16%, transparent);
  pointer-events: none;
}
.cfa-page-report tbody tr:focus-within > td {
  background-color: var(--cfa-surface-2);
}
@media (hover: hover) {
  .cfa-page-report tbody tr:hover > td { background-color: var(--cfa-surface-2); }
}
.page-pagination { align-items: center; justify-content: end; margin-top: 1rem; }
</style>
