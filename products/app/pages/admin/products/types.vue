<script setup lang="ts">
import { computed, ref } from "vue";
import type { ProductTypeDocument } from "../../../types/schema";
import ProductTypeEditor from "../../../components/builder/ProductTypeEditor.vue";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
import { createProductTypeDraft } from "../../../utils/product-type-editor";
import {
  canStartNewProductType,
  chooseProductTypeId,
  cloneProductTypeForEditing,
} from "../../../utils/product-type-workbench";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const store = useProductSchemaStore();
const draft = ref<ProductTypeDocument | null>(null);
const selectedTypeId = ref<string | null>(null);
const error = ref("");

const selectedType = computed(() =>
  store.productTypes.find((type) => type.id === selectedTypeId.value) ?? null,
);
const canStartNewType = computed(() =>
  canStartNewProductType(draft.value, store.saving, store.deleting),
);

onMounted(async () => {
  await store.loadWorkspace();
  selectedTypeId.value = chooseProductTypeId(store.productTypes);
});

const nextSequence = (): number => {
  let sequence = 1;
  const ids = new Set(store.productTypes.map((type) => type.id));
  while (ids.has(`product-type-${sequence}`)) sequence += 1;
  return sequence;
};

const createType = () => {
  if (!canStartNewType.value) return;
  error.value = "";
  selectedTypeId.value = null;
  draft.value = createProductTypeDraft(nextSequence());
};

const selectType = (id: string) => {
  if (draft.value) return;
  error.value = "";
  selectedTypeId.value = chooseProductTypeId(store.productTypes, id);
};

const editType = () => {
  if (!selectedType.value) return;
  error.value = "";
  draft.value = cloneProductTypeForEditing(selectedType.value);
};

const cancelEditing = () => {
  error.value = "";
  draft.value = null;
  selectedTypeId.value = chooseProductTypeId(
    store.productTypes,
    selectedTypeId.value,
  );
};

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const save = async () => {
  if (!draft.value) return;
  error.value = "";
  try {
    const saved = await store.saveType(draft.value);
    selectedTypeId.value = saved.id;
    draft.value = null;
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const remove = async () => {
  if (!draft.value?._rev) return;
  if (!globalThis.confirm(`Delete product type “${draft.value.name}”?`)) return;
  error.value = "";
  try {
    const removedId = draft.value.id;
    await store.deleteType(draft.value);
    draft.value = null;
    selectedTypeId.value = chooseProductTypeId(
      store.productTypes,
      selectedTypeId.value === removedId ? null : selectedTypeId.value,
    );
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
      <button type="button" :disabled="!canStartNewType" @click="createType">
        New type
      </button>
    </template>
    <ProductTypeEditor
      v-model="draft"
      :selected-type="selectedType"
      :saved-types="store.productTypes"
      :fields="store.fields"
      :fragments="store.fragments"
      :saving="store.saving"
      :deleting="store.deleting"
      :error="error"
      @select="selectType"
      @edit="editType"
      @cancel="cancelEditing"
      @save="save"
      @delete="remove"
    />
  </ProductAdminFrame>
</template>
