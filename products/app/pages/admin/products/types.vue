<script setup lang="ts">
import type { ProductTypeDocument } from "../../../types/schema";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductFormBuilder from "../../../components/builder/ProductFormBuilder.vue";
import ProductSchemaDiff from "../../../components/builder/ProductSchemaDiff.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const store = useProductSchemaStore(); const selectedId = ref(""); const draft = ref<ProductTypeDocument | null>(null);
onMounted(() => store.loadWorkspace());
watch(selectedId, (id) => { const source = store.productTypes.find((item) => item.id === id); draft.value = source ? JSON.parse(JSON.stringify(source)) : null; });
const save = async () => { if (draft.value) draft.value = await store.saveType(draft.value); };
const publish = async () => { if (draft.value) await store.publishType(draft.value); };
</script>

<template>
  <ProductAdminFrame eyebrow="Schema architecture" title="Product types" description="Compose reusable fragments with type-local visual categories and sections, then publish an immutable form contract.">
    <template #actions><button type="button" :disabled="!draft || store.saving" @click="save">Save draft</button><button type="button" :disabled="!draft?._rev || store.publishing" @click="publish">Publish</button></template>
    <div class="schema-workbench"><aside><label>Type<select v-model="selectedId"><option value="">Select…</option><option v-for="type in store.productTypes" :key="type.id" :value="type.id">{{ type.name }} · v{{ type.publishedVersion ?? 'draft' }}</option></select></label><ProductSchemaDiff v-if="draft" :after="draft.localLayout" /></aside><ProductFormBuilder v-if="draft" v-model="draft.localLayout" :definitions="store.fields" :fragments="store.fragments" /></div>
  </ProductAdminFrame>
</template>

<style scoped>.schema-workbench{display:grid;grid-template-columns:16rem minmax(0,1fr);gap:1.5rem}.schema-workbench aside{display:grid;align-content:start;gap:1rem;border-top:3px solid #28231e;background:#eee6da;padding:1rem}.schema-workbench label{display:grid;gap:.5rem;font-size:.65rem;font-weight:800;text-transform:uppercase}.schema-workbench select{border:0;border-bottom:1px solid #302a24;background:transparent;padding:.6rem 0}@media(max-width:850px){.schema-workbench{grid-template-columns:1fr}}</style>
