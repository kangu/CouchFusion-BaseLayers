<script setup lang="ts">
import type { ProductFormFragmentDocument } from "../../../types/schema";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductFormBuilder from "../../../components/builder/ProductFormBuilder.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const store=useProductSchemaStore(); const selectedId=ref(""); const draft=ref<ProductFormFragmentDocument|null>(null);
onMounted(()=>store.loadWorkspace()); watch(selectedId,(id)=>{const source=store.fragments.find(item=>item.id===id);draft.value=source?JSON.parse(JSON.stringify(source)):null});
const save=async()=>{if(!draft.value)return;const response=await $fetch<{data:ProductFormFragmentDocument}>("/api/admin/products/schema/fragments",{method:"POST",body:draft.value});draft.value=response.data;await store.loadWorkspace()};
</script>
<template><ProductAdminFrame eyebrow="Reusable schema" title="Form fragments" description="Maintain reusable category and section groups that product types can compose in a deterministic order."><template #actions><button type="button" :disabled="!draft" @click="save">Save fragment</button></template><label class="selector">Fragment<select v-model="selectedId"><option value="">Select…</option><option v-for="fragment in store.fragments" :key="fragment.id" :value="fragment.id">{{ fragment.name }}</option></select></label><ProductFormBuilder v-if="draft" v-model="draft.layout" :definitions="store.fields" /></ProductAdminFrame></template>
<style scoped>.selector{display:grid;gap:.5rem;max-width:20rem;margin-bottom:1rem;font-size:.65rem;font-weight:800;text-transform:uppercase}.selector select{border:0;border-bottom:1px solid #302a24;background:#eee6da;padding:.7rem}</style>
