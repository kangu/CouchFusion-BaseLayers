<script setup lang="ts">
import { computed } from "vue";
import type {
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeForm,
} from "../../types/schema";
import {
  addProductTypeField,
  cloneProductTypeForm,
  moveProductTypeField,
  moveProductTypeFieldToSection,
  removeProductTypeField,
  updateProductTypeField,
} from "../../utils/form-builder";
import ProductFormSection from "./ProductFormSection.vue";

const props = withDefaults(defineProps<{
  modelValue: ProductTypeForm;
  readonly?: boolean;
}>(), { readonly: false });

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductTypeForm): void;
}>();

const sectionOptions = computed(() =>
  props.modelValue.sections.map((section) => ({
    id: section.id,
    label: section.title,
  })),
);

const clone = () => cloneProductTypeForm(props.modelValue);

const addSection = () => {
  const draft = clone();
  const ids = new Set(draft.sections.map((section) => section.id));
  let sequence = 1;
  while (ids.has(`section-${sequence}`)) sequence += 1;
  draft.sections.push({
    id: `section-${sequence}`,
    title: `Section ${sequence}`,
    description: "",
    fields: [],
  });
  emit("update:modelValue", draft);
};

const updateSection = (
  sectionId: string,
  patch: { title?: string; description?: string },
) => {
  const draft = clone();
  const section = draft.sections.find((item) => item.id === sectionId);
  if (!section) return;
  Object.assign(section, patch);
  emit("update:modelValue", draft);
};

const removeSection = (sectionId: string) => {
  const draft = clone();
  draft.sections = draft.sections.filter((section) => section.id !== sectionId);
  emit("update:modelValue", draft);
};

const moveSection = (sectionId: string, delta: number) => {
  const draft = clone();
  const index = draft.sections.findIndex((item) => item.id === sectionId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= draft.sections.length) return;
  const [section] = draft.sections.splice(index, 1);
  draft.sections.splice(target, 0, section!);
  emit("update:modelValue", draft);
};

const addField = (sectionId: string, fieldType: ProductCoreFieldType) =>
  emit(
    "update:modelValue",
    addProductTypeField(props.modelValue, sectionId, fieldType),
  );

const updateField = (field: ProductTypeField) =>
  emit(
    "update:modelValue",
    updateProductTypeField(props.modelValue, field),
  );

const removeField = (fieldId: string) =>
  emit(
    "update:modelValue",
    removeProductTypeField(props.modelValue, fieldId),
  );

const moveField = (fieldId: string, delta: number) =>
  emit(
    "update:modelValue",
    moveProductTypeField(props.modelValue, fieldId, delta),
  );

const moveFieldToSection = (fieldId: string, sectionId: string) =>
  emit(
    "update:modelValue",
    moveProductTypeFieldToSection(props.modelValue, fieldId, sectionId),
  );
</script>

<template>
  <section class="pfb-builder pa-card" :class="{ 'pfb-builder--readonly': readonly }">
    <header class="pfb-builder__masthead">
      <div>
        <p>Product form</p>
        <h2>Sections and fields</h2>
        <span>Fields live directly inside this Product Type.</span>
      </div>
      <button
        type="button"
        data-testid="add-section"
        :disabled="readonly"
        @click="addSection"
      >
        Add section
      </button>
    </header>

    <div class="pfb-canvas">
      <ProductFormSection
        v-for="section in modelValue.sections"
        :key="section.id"
        :section="section"
        :readonly="readonly"
        :section-options="sectionOptions"
        @update-section="updateSection(section.id, $event)"
        @remove-section="removeSection(section.id)"
        @move-section="moveSection(section.id, $event)"
        @add-field="addField(section.id, $event)"
        @update-field="updateField"
        @remove-field="removeField"
        @move-field="moveField($event[0], $event[1])"
        @move-field-to-section="moveFieldToSection($event[0], $event[1])"
      />
      <div v-if="!modelValue.sections.length" class="pfb-empty pa-empty">
        <strong>No sections</strong>
        <span>Add a section, then compose it from core fields.</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pfb-builder { display: grid; gap: 1rem; }
.pfb-builder__masthead { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.pfb-builder__masthead p { margin: 0; color: var(--pa-accent); font-size: .75rem; font-weight: 700; }
.pfb-builder__masthead h2 { margin: .2rem 0; color: var(--pa-text); font-size: 1.35rem; line-height: 1.2; }
.pfb-builder__masthead span, .pfb-empty span { color: var(--pa-text-muted); font-size: .875rem; }
.pfb-builder__masthead button { min-height: 2.75rem; border: 1px solid var(--pa-accent); border-radius: var(--pa-radius-sm); background: var(--pa-accent); padding: .6rem .85rem; color: #fff; font: inherit; font-size: .85rem; font-weight: 700; cursor: pointer; }
.pfb-canvas { display: grid; gap: 1rem; }
.pfb-empty { gap: .4rem; }
.pfb-empty strong { font-size: 1rem; }
.pfb-builder--readonly { opacity: .82; }
.pfb-builder button:disabled { cursor: not-allowed; opacity: .45; }
@media (max-width: 700px) {
  .pfb-builder__masthead { align-items: stretch; flex-direction: column; }
}
</style>
