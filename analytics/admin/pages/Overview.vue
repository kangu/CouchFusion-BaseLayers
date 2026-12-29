<script setup lang="ts">
/**
 * /admin/analytics — dashboard overview.
 */
import ExperimentFilter from "../components/ExperimentFilter.vue";
import AnalyticsFrame from "../components/AnalyticsFrame.vue";
import AnalyticsToolbar from "../components/AnalyticsToolbar.vue";
import OverviewDashboard from "../components/OverviewDashboard.vue";
import SegmentPicker from "../components/SegmentPicker.vue";
import SiteGate from "../components/SiteGate.vue";
import { createAnalyticsApi } from "../composables/useAnalyticsApi";
import { useAnalyticsState } from "../composables/useAnalyticsState";

definePageMeta({ middleware: ["auth", "role-auth"], authAllowedRoles: ["admin", "analytics_viewer"] });
useHead({ title: "Analytics" });

// composables
const api = createAnalyticsApi("/api/analytics/admin");
const state = useAnalyticsState(api, true);
</script>

<template>
  <AnalyticsFrame title="Analytics" subtitle="Totals update about once a minute. This page checks every 30 seconds.">
    <template #actions>
      <NuxtLink class="cfa-btn" to="/admin/analytics/realtime">● Realtime</NuxtLink>
    </template>
    <SiteGate :state="state">
      <AnalyticsToolbar :state="state" />
      <ExperimentFilter :state="state" />
      <SegmentPicker :api="api" :state="state" style="margin: -8px 0 12px" />
      <OverviewDashboard :api="api" :state="state" />
    </SiteGate>
  </AnalyticsFrame>
</template>
