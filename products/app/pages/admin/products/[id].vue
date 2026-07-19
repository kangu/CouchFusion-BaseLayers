<script setup lang="ts">
import type { SaveProductInput } from "../../../../server/services/catalog-service";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductEditor from "../../../components/editor/ProductEditor.vue";
import { useProductsStore } from "../../../stores/products";
import { useProductSchemaStore } from "../../../stores/product-schema";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
const route = useRoute(); const products = useProductsStore(); const schemas = useProductSchemaStore();
const draft = ref<SaveProductInput | null>(null); const revision = ref<string>();
onMounted(async () => {
  await products.loadCategories();
  const aggregate = await products.loadProduct(String(route.params.id));
  await schemas.loadVersion(aggregate.product.productTypeId, aggregate.product.schemaVersion);
  revision.value = aggregate.product._rev;
  const skus = aggregate.skus.map((sku) => ({ id: sku._id.split(":").at(-1), code: sku.code, name: sku.name, status: sku.status, price: sku.price, currency: sku.currency, isDefault: sku.isDefault, values: sku.values }));
  const defaultSku = aggregate.skus.find((sku) => sku.isDefault);
  draft.value = { id: String(route.params.id), productTypeId: aggregate.product.productTypeId, commerceMode: aggregate.product.commerceMode, name: aggregate.product.name, slug: aggregate.product.slug, status: aggregate.product.status, categoryIds: aggregate.product.categoryIds, values: aggregate.product.values, simpleSku: defaultSku && aggregate.product.commerceMode === "simple" ? { code: defaultSku.code, name: defaultSku.name, status: defaultSku.status, price: defaultSku.price, currency: defaultSku.currency, values: defaultSku.values } : undefined, skus: aggregate.product.commerceMode === "variant" ? skus : [] };
});
const save = async () => { if (draft.value) { const saved = await products.saveProduct(draft.value, revision.value); revision.value = saved.product._rev; } };
</script>

<template>
  <ProductAdminFrame eyebrow="Catalog edit" :title="draft?.name || 'Loading product…'" description="Edits are revision-safe and validated against the product's immutable schema version.">
    <template #actions><button type="button" :disabled="!draft || products.saving" @click="save">Save changes</button></template>
    <ProductEditor v-if="draft && schemas.activeVersion" v-model="draft" :schema="schemas.activeVersion" :categories="products.categories" :issues="products.issues.map(issue => ({ fieldId: issue.fieldId ?? '', message: issue.message }))" />
  </ProductAdminFrame>
</template>
