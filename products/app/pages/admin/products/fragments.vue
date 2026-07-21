<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { ProductFormFragmentDocument } from "../../../types/schema";
import ProductFormFragmentEditor from "../../../components/builder/ProductFormFragmentEditor.vue";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
import { createProductFormFragmentDraft } from "../../../utils/product-form-fragment-editor";
import {
  canStartNewProductFormFragment,
  chooseProductFormFragmentId,
  cloneProductFormFragmentForEditing,
} from "../../../utils/product-form-fragment-workbench";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin", "product-forms-manager"],
});

const store = useProductSchemaStore();
const draft = ref<ProductFormFragmentDocument | null>(null);
const selectedFragmentId = ref<string | null>(null);
const error = ref("");

const selectedFragment = computed(() =>
  store.fragments.find((fragment) =>
    fragment.id === selectedFragmentId.value,
  ) ?? null,
);
const canStartNewFragment = computed(() =>
  canStartNewProductFormFragment(
    draft.value,
    store.saving,
    store.deleting,
  ),
);

onMounted(async () => {
  await store.loadWorkspace();
  selectedFragmentId.value = chooseProductFormFragmentId(store.fragments);
});

const nextSequence = (): number => {
  let sequence = 1;
  const ids = new Set(store.fragments.map((fragment) => fragment.id));
  while (ids.has(`fragment-${sequence}`)) sequence += 1;
  return sequence;
};

const createFragment = () => {
  if (!canStartNewFragment.value) return;
  error.value = "";
  selectedFragmentId.value = null;
  draft.value = createProductFormFragmentDraft(nextSequence());
};

const selectFragment = (id: string) => {
  if (draft.value) return;
  error.value = "";
  selectedFragmentId.value = chooseProductFormFragmentId(
    store.fragments,
    id,
  );
};

const editFragment = () => {
  if (!selectedFragment.value) return;
  error.value = "";
  draft.value = cloneProductFormFragmentForEditing(selectedFragment.value);
};

const cancelEditing = () => {
  error.value = "";
  draft.value = null;
  selectedFragmentId.value = chooseProductFormFragmentId(
    store.fragments,
    selectedFragmentId.value,
  );
};

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const save = async () => {
  if (!draft.value) return;
  error.value = "";
  try {
    const saved = await store.saveFragment(draft.value);
    selectedFragmentId.value = saved.id;
    draft.value = null;
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const remove = async () => {
  if (!draft.value?._rev) return;
  if (!globalThis.confirm(`Delete form fragment “${draft.value.name}”?`)) {
    return;
  }
  error.value = "";
  try {
    const removedId = draft.value.id;
    await store.deleteFragment(draft.value);
    draft.value = null;
    selectedFragmentId.value = chooseProductFormFragmentId(
      store.fragments,
      selectedFragmentId.value === removedId
        ? null
        : selectedFragmentId.value,
    );
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Reusable form architecture"
    title="Form fragments"
    description="Compose reusable visual categories, sections, and field placements for product types."
  >
    <template #actions>
      <button
        type="button"
        :disabled="!canStartNewFragment"
        @click="createFragment"
      >
        New fragment
      </button>
    </template>
    <ProductFormFragmentEditor
      v-model="draft"
      :selected-fragment="selectedFragment"
      :saved-fragments="store.fragments"
      :fields="store.fields"
      :product-types="store.productTypes"
      :saving="store.saving"
      :deleting="store.deleting"
      :error="error"
      @select="selectFragment"
      @edit="editFragment"
      @cancel="cancelEditing"
      @save="save"
      @delete="remove"
    />
  </ProductAdminFrame>
</template>
