<script setup lang="ts">
import type { ProductSchemaVersionDocument } from "../../../types/schema";
import type { SaveProductInput } from "../../../../server/services/catalog-service";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductEditor from "../../../components/editor/ProductEditor.vue";
import { useProductsStore } from "../../../stores/products";
import { useProductSchemaStore } from "../../../stores/product-schema";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const products = useProductsStore();
const schemas = useProductSchemaStore();
const selectedTypeId = ref("");
const schema = ref<ProductSchemaVersionDocument | null>(null);
const draft = ref<SaveProductInput | null>(null);

onMounted(async () => { await Promise.all([schemas.loadWorkspace(), products.loadCategories()]); });
const selectType = async () => {
  const type = schemas.productTypes.find((item) => item.id === selectedTypeId.value);
  if (!type?.publishedVersion) return;
  schema.value = await schemas.loadVersion(type.id, type.publishedVersion);
  draft.value = { id: crypto.randomUUID(), productTypeId: type.id, commerceMode: type.commerceMode, name: "", slug: "", status: "draft", categoryIds: [], values: {}, simpleSku: type.commerceMode === "simple" ? { code: "", name: "", status: "draft", price: 0, currency: "RON", values: {} } : undefined, skus: [] };
};
const save = async () => { if (draft.value) { const saved = await products.saveProduct(draft.value); await navigateTo(`/admin/products/${saved.product._id.slice('product:'.length)}`); } };
</script>

<template>
  <ProductAdminFrame eyebrow="Catalog intake" title="New product" description="Choose a published product type before composing sellable data.">
    <template #actions><button type="button" :disabled="!draft || products.saving" @click="save">Save draft</button></template>
    <label v-if="!schema" class="type-gate"><span>Published product type</span><select v-model="selectedTypeId" @change="selectType"><option value="">Choose a type…</option><option v-for="type in schemas.productTypes.filter(item => item.publishedVersion)" :key="type.id" :value="type.id">{{ type.name }} · {{ type.commerceMode }}</option></select></label>
    <ProductEditor v-if="schema && draft" v-model="draft" :schema="schema" :categories="products.categories" :issues="products.issues.map(issue => ({ fieldId: issue.fieldId ?? '', message: issue.message }))" />
  </ProductAdminFrame>
</template>

<style scoped>.type-gate{display:grid;gap:.6rem;max-width:32rem;border-left:4px solid #d9480f;background:#f3ece1;padding:1.5rem}.type-gate span{font-size:.65rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.type-gate select{border:0;border-bottom:1px solid #312b25;background:transparent;padding:.7rem 0;font-size:1rem}</style>
