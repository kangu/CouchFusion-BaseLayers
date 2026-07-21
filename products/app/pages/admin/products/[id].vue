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

const route = useRoute();
const products = useProductsStore();
const forms = useProductSchemaStore();
const draft = ref<SaveProductInput | null>(null);
const productType = ref<ProductTypeDocument | null>(null);
const revision = ref<string>();

onMounted(async () => {
  await Promise.all([products.loadCategories(), forms.loadProductTypes()]);
  const aggregate = await products.loadProduct(String(route.params.id));
  productType.value = forms.productTypes.find(
    (type) => type.id === aggregate.product.productTypeId,
  ) ?? null;
  revision.value = aggregate.product._rev;
  const skus = aggregate.skus.map((sku) => ({
    id: sku._id.split(":").at(-1),
    code: sku.code,
    name: sku.name,
    status: sku.status,
    price: sku.price,
    currency: sku.currency,
    isDefault: sku.isDefault,
    values: sku.values,
  }));
  const defaultSku = aggregate.skus.find((sku) => sku.isDefault);
  draft.value = {
    id: String(route.params.id),
    productTypeId: aggregate.product.productTypeId,
    commerceMode: aggregate.product.commerceMode,
    name: aggregate.product.name,
    slug: aggregate.product.slug,
    status: aggregate.product.status,
    categoryIds: aggregate.product.categoryIds,
    values: aggregate.product.values,
    simpleSku:
      defaultSku && aggregate.product.commerceMode === "simple"
        ? {
            code: defaultSku.code,
            name: defaultSku.name,
            status: defaultSku.status,
            price: defaultSku.price,
            currency: defaultSku.currency,
            values: defaultSku.values,
          }
        : undefined,
    skus: aggregate.product.commerceMode === "variant" ? skus : [],
  };
});

const save = async () => {
  if (!draft.value) return;
  const saved = await products.saveProduct(draft.value, revision.value);
  revision.value = saved.product._rev;
};
const saveInventory = async (input: { skuId: string; available: number; expectedRevision?: string }) => {
  await products.saveInventory(input.skuId, input.available, input.expectedRevision);
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Catalog edit"
    :title="draft?.name || 'Loading product…'"
    description="Edits are revision-safe and validated against the product type's current form."
  >
    <template #actions>
      <button type="button" :disabled="!draft || products.saving" @click="save">
        Save changes
      </button>
    </template>
    <p v-if="draft && !productType" role="alert">
      The product type for this product is unavailable.
    </p>
    <ProductEditor
      v-if="draft && productType"
      v-model="draft"
      :product-type="productType"
      :categories="products.categories"
      :issues="products.issues.map(issue => ({ fieldId: issue.fieldId ?? '', message: issue.message }))"
      :inventory="products.active?.inventory ?? []"
      :disabled="products.saving || products.savingInventory"
      @save-inventory="saveInventory"
    />
  </ProductAdminFrame>
</template>
