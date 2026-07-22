<script setup lang="ts">
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import type {
  MigrationDiscovery,
  MigrationReport,
} from "../../../../server/services/migration-service";
definePageMeta({ layout:"admin-workspace",middleware:["auth","role-auth"],authAllowedRoles:["admin"] });
const appSlug=ref("");const sourceDatabase=ref("");const loading=ref(false);const discovery=ref<MigrationDiscovery|null>(null);const report=ref<MigrationReport|null>(null);
const discover=async()=>{loading.value=true;try{const response=await $fetch<{data:MigrationDiscovery}>("/api/admin/products/migrations/discover",{method:"POST",body:{appSlug:appSlug.value,sourceDatabase:sourceDatabase.value}});discovery.value=response.data}finally{loading.value=false}};
const dryRun=async()=>{loading.value=true;try{const response=await $fetch<{data:MigrationReport}>("/api/admin/products/migrations/dry-run",{method:"POST",body:{appSlug:appSlug.value,sourceDatabase:sourceDatabase.value}});report.value=response.data}finally{loading.value=false}};
const execute=async()=>{if(!report.value)return;loading.value=true;try{const response=await $fetch<{data:MigrationReport}>("/api/admin/products/migrations/execute",{method:"POST",body:{jobId:report.value.jobId}});report.value=response.data}finally{loading.value=false}};
</script>
<template><ProductAdminFrame eyebrow="Legacy intake" title="Migrations" description="Discover, review, and import a consuming app's flat orders catalog into its isolated products database."><template #actions><button type="button" :disabled="loading||!appSlug||!sourceDatabase" @click="discover">Discover</button><button type="button" :disabled="loading||!discovery" @click="dryRun">Dry run</button><button type="button" :disabled="loading||report?.state!=='dry_run_complete'" @click="execute">Execute</button></template><section class="migration-state pa-card"><div class="migration-form"><label><span>App slug</span><input v-model="appSlug" placeholder="kids-store" /></label><label><span>Source database</span><input v-model="sourceDatabase" placeholder="kids-store-orders" /></label></div><div v-if="discovery" class="migration-proof pa-panel"><span>Source proof</span><h2>{{ discovery.count }} legacy products</h2><p>Revision {{ discovery.sourceRevision }} · stock {{ discovery.totalStock }} · signature <code>{{ discovery.sourceSignature.slice(0,16) }}</code></p></div><div v-if="report" class="migration-proof pa-panel"><span>Job {{ report.state }}</span><h2>{{ report.created }} created / {{ report.skipped }} skipped</h2><p>Stock parity: {{ report.stockParity?'verified':'failed' }} · failures {{ report.failed }}</p></div></section></ProductAdminFrame></template>
<style scoped>
.migration-state { display: grid; grid-template-columns: minmax(16rem, 0.7fr) minmax(0, 1fr); gap: 1rem; }
.migration-form { display: grid; align-content: start; gap: 1rem; }
.migration-form label { display: grid; gap: 0.4rem; }
.migration-proof { box-shadow: none; }
.migration-proof > span { color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.migration-proof h2 { margin: 0.4rem 0; font-size: 1.25rem; }
.migration-proof p { margin: 0; color: var(--pa-text-muted); line-height: 1.6; }
.migration-proof code { font-size: 0.75rem; }
@media(max-width:760px) { .migration-state { grid-template-columns: minmax(0, 1fr); } }
</style>
