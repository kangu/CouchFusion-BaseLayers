<script setup lang="ts">
import { ref } from "vue";
import type { ProductTypeDocument } from "../../../types/schema";
import type { SaveProductInput } from "../../../../server/services/catalog-service";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import ProductEditor from "../../../components/editor/ProductEditor.vue";
import { useProductsStore } from "../../../stores/products";
import { useProductSchemaStore } from "../../../stores/product-schema";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const products = useProductsStore();
const forms = useProductSchemaStore();
const selectedTypeId = ref("");
const productType = ref<ProductTypeDocument | null>(null);
const draft = ref<SaveProductInput | null>(null);

onMounted(async () => {
  await Promise.all([forms.loadProductTypes(), products.loadCategories()]);
});

const selectType = () => {
  const selected = forms.productTypes.find(
    (item) => item.id === selectedTypeId.value,
  );
  productType.value = selected ?? null;
  draft.value = selected
    ? {
        id: crypto.randomUUID(),
        productTypeId: selected.id,
        commerceMode: selected.commerceMode,
        name: "",
        slug: "",
        status: "draft",
        categoryIds: [],
        values: {},
        simpleSku:
          selected.commerceMode === "simple"
            ? {
                code: "",
                name: "Untitled product",
                status: "active",
                price: 0,
                currency: "RON",
                values: {},
              }
            : undefined,
        skus: [],
      }
    : null;
};

const save = async () => {
  if (!draft.value) return;
  const saved = await products.saveProduct(draft.value);
  await navigateTo(
    `/admin/products/${saved.product._id.slice("product:".length)}`,
  );
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Catalog intake"
    title="New product"
    description="Choose a saved product type, then compose its sellable data."
  >
    <template #actions>
      <button type="button" :disabled="!draft || products.saving" @click="save">
        Save product
      </button>
    </template>
    <label v-if="!productType" class="type-gate pa-card">
      <span>Product type</span>
      <select v-model="selectedTypeId" @change="selectType">
        <option value="">Choose a type…</option>
        <option v-for="type in forms.productTypes" :key="type.id" :value="type.id">
          {{ type.name }} · {{ type.commerceMode }}
        </option>
      </select>
    </label>
    <ProductEditor
      v-if="productType && draft"
      v-model="draft"
      :product-type="productType"
      :categories="products.categories"
      :issues="products.issues.map(issue => ({ fieldId: issue.fieldId ?? '', message: issue.message }))"
    />
  </ProductAdminFrame>
</template>

<style scoped>
.type-gate { display: grid; gap: 0.65rem; max-width: 34rem; }
.type-gate span { color: var(--pa-text); font-size: 0.875rem; font-weight: 700; }
</style>
