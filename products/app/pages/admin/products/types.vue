<script setup lang="ts">
import { ref } from "vue";
import type { ProductTypeDocument } from "../../../types/schema";
import ProductTypeEditor from "../../../components/builder/ProductTypeEditor.vue";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
import { createProductTypeDraft } from "../../../utils/product-type-editor";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const store = useProductSchemaStore();
const draft = ref<ProductTypeDocument | null>(null);
const error = ref("");

onMounted(() => store.loadWorkspace());

const nextSequence = (): number => {
  let sequence = 1;
  const ids = new Set(store.productTypes.map((type) => type.id));
  while (ids.has(`product-type-${sequence}`)) sequence += 1;
  return sequence;
};

const createType = () => {
  error.value = "";
  draft.value = createProductTypeDraft(nextSequence());
};

const selectType = (id: string) => {
  error.value = "";
  const source = store.productTypes.find((type) => type.id === id);
  draft.value = source ? structuredClone(source) : null;
};

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const save = async () => {
  if (!draft.value) return;
  error.value = "";
  try {
    draft.value = await store.saveType(draft.value);
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const remove = async () => {
  if (!draft.value?._rev) return;
  if (!globalThis.confirm(`Delete product type “${draft.value.name}”?`)) return;
  error.value = "";
  try {
    await store.deleteType(draft.value);
    draft.value = null;
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Product form architecture"
    title="Product types"
    description="Compose reusable fields and fragments into immediately usable product forms."
  >
    <template #actions>
      <button type="button" @click="createType">New type</button>
    </template>
    <ProductTypeEditor
      v-model="draft"
      :saved-types="store.productTypes"
      :fields="store.fields"
      :fragments="store.fragments"
      :saving="store.saving"
      :deleting="store.deleting"
      :error="error"
      @select="selectType"
      @save="save"
      @delete="remove"
    />
  </ProductAdminFrame>
</template>
