<script setup lang="ts">
import { ref } from "vue";
import type { ProductTypeDocument } from "../../../../../types/schema";
import ProductTypeFormActions from "../../../../../components/builder/ProductTypeFormActions.vue";
import ProductTypeEditor from "../../../../../components/builder/ProductTypeEditor.vue";
import ProductAdminFrame from "../../../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../../../stores/product-schema";
import { cloneProductTypeForEditing } from "../../../../../utils/product-type-workbench";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const route = useRoute();
const store = useProductSchemaStore();
const draft = ref<ProductTypeDocument | null>(null);
const error = ref("");

onMounted(async () => {
  await store.loadWorkspace();
  const id = String(route.params.id);
  const saved = store.productTypes.find((type) => type.id === id);
  draft.value = saved ? cloneProductTypeForEditing(saved) : null;
});

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const backToOverview = async (typeId?: string) => {
  await navigateTo({
    path: "/admin/products/types",
    ...(typeId ? { query: { type: typeId } } : {}),
  });
};

const save = async () => {
  if (!draft.value) return;
  error.value = "";
  try {
    const saved = await store.saveType(draft.value);
    await backToOverview(saved.id);
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const remove = async () => {
  if (!draft.value?._rev) return;
  if (!globalThis.confirm(`Delete product type “${draft.value.name}”?`)) {
    return;
  }
  error.value = "";
  try {
    await store.deleteType(draft.value);
    await backToOverview();
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const cancel = async () => {
  await backToOverview(draft.value?.id);
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Product form architecture"
    :title="draft ? `Edit ${draft.name}` : 'Edit product type'"
    description="Edit the current Product Type in a dedicated full-width workspace."
  >
    <template v-if="draft" #actions>
      <ProductTypeFormActions
        :saving="store.saving"
        :deleting="store.deleting"
        :show-delete="true"
        @save="save"
        @cancel="cancel"
        @remove="remove"
      />
    </template>

    <template v-if="draft">
      <ProductTypeEditor
        v-model="draft"
        :saving="store.saving"
        :deleting="store.deleting"
        :error="error"
      />
      <ProductTypeFormActions
        class="form-actions"
        :saving="store.saving"
        :deleting="store.deleting"
        :show-delete="true"
        @save="save"
        @cancel="cancel"
        @remove="remove"
      />
    </template>
    <div
      v-else-if="!store.loading"
      class="pa-empty"
      data-testid="type-not-found"
    >
      <strong>Product type not found</strong>
      <NuxtLink to="/admin/products/types">
        Back to Product types
      </NuxtLink>
    </div>
    <div v-else class="pa-empty">
      Loading Product Type editor…
    </div>
  </ProductAdminFrame>
</template>
