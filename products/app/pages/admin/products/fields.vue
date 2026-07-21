<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ProductFieldEditor from "../../../components/builder/ProductFieldEditor.vue";
import ProductAdminFrame from "../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../stores/product-schema";
import type { ProductFieldDefinitionDocument } from "../../../types/schema";
import { createProductFieldDraft } from "../../../utils/product-field-editor";
import {
  canStartNewProductField,
  chooseProductFieldId,
  cloneProductFieldForEditing,
} from "../../../utils/product-field-workbench";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin", "product-forms-manager"],
});

const store = useProductSchemaStore();
const draft = ref<ProductFieldDefinitionDocument | null>(null);
const selectedFieldId = ref<string | null>(null);
const error = ref("");

const selectedField = computed(() =>
  store.fields.find((field) => field.id === selectedFieldId.value) ?? null,
);
const canStartNewField = computed(() =>
  canStartNewProductField(draft.value, store.saving, store.loading),
);

onMounted(async () => {
  await store.loadWorkspace();
  selectedFieldId.value = chooseProductFieldId(store.fields);
});

const nextSequence = (): number => {
  let sequence = 1;
  const ids = new Set(store.fields.map((field) => field.id));
  while (ids.has(`field-${sequence}`)) sequence += 1;
  return sequence;
};

const createField = () => {
  if (!canStartNewField.value) return;
  error.value = "";
  selectedFieldId.value = null;
  draft.value = createProductFieldDraft(nextSequence());
};

const selectField = (id: string) => {
  if (draft.value || store.saving) return;
  error.value = "";
  selectedFieldId.value = chooseProductFieldId(store.fields, id);
};

const editField = () => {
  if (!selectedField.value || store.saving) return;
  error.value = "";
  draft.value = cloneProductFieldForEditing(selectedField.value);
};

const cancelEditing = () => {
  if (store.saving) return;
  error.value = "";
  draft.value = null;
  selectedFieldId.value = chooseProductFieldId(
    store.fields,
    selectedFieldId.value,
  );
};

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const save = async () => {
  if (!draft.value || store.saving) return;
  error.value = "";
  try {
    const saved = await store.saveField(draft.value);
    selectedFieldId.value = saved.id;
    draft.value = null;
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Typed vocabulary"
    title="Fields"
    description="Create and inspect reusable typed definitions; visual placement remains in fragments and product types."
  >
    <template #actions>
      <button
        type="button"
        :disabled="!canStartNewField"
        @click="createField"
      >
        New field
      </button>
    </template>
    <ProductFieldEditor
      v-model="draft"
      :selected-field="selectedField"
      :saved-fields="store.fields"
      :renderer-ids="store.rendererIds"
      :saving="store.saving"
      :error="error"
      @select="selectField"
      @edit="editField"
      @cancel="cancelEditing"
      @save="save"
    />
  </ProductAdminFrame>
</template>
