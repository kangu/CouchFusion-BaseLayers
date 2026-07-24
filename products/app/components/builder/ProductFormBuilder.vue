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
import ProductFormCategory from "./ProductFormCategory.vue";

const props = withDefaults(defineProps<{
  modelValue: ProductTypeForm;
  readonly?: boolean;
}>(), { readonly: false });

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductTypeForm): void;
}>();

const sectionOptions = computed(() =>
  props.modelValue.categories.flatMap((category) =>
    category.sections.map((section) => ({
      id: section.id,
      label: `${category.title} / ${section.title}`,
    })),
  ),
);

const clone = () => cloneProductTypeForm(props.modelValue);

const addCategory = () => {
  const draft = clone();
  const ids = new Set(draft.categories.map((category) => category.id));
  let sequence = 1;
  while (ids.has(`category-${sequence}`)) sequence += 1;
  draft.categories.push({
    id: `category-${sequence}`,
    title: `Category ${sequence}`,
    description: "",
    sections: [],
  });
  emit("update:modelValue", draft);
};

const addSection = (categoryId: string) => {
  const draft = clone();
  const category = draft.categories.find((item) => item.id === categoryId);
  if (!category) return;
  const ids = new Set(
    draft.categories.flatMap((item) =>
      item.sections.map((section) => section.id),
    ),
  );
  let sequence = 1;
  while (ids.has(`section-${sequence}`)) sequence += 1;
  category.sections.push({
    id: `section-${sequence}`,
    title: `Section ${sequence}`,
    description: "",
    fields: [],
  });
  emit("update:modelValue", draft);
};

const updateCategory = (
  categoryId: string,
  patch: { title?: string; description?: string },
) => {
  const draft = clone();
  const category = draft.categories.find((item) => item.id === categoryId);
  if (!category) return;
  Object.assign(category, patch);
  emit("update:modelValue", draft);
};

const updateSection = (
  sectionId: string,
  patch: { title?: string; description?: string },
) => {
  const draft = clone();
  for (const category of draft.categories) {
    const section = category.sections.find((item) => item.id === sectionId);
    if (section) {
      Object.assign(section, patch);
      emit("update:modelValue", draft);
      return;
    }
  }
};

const removeCategory = (categoryId: string) => {
  const draft = clone();
  draft.categories = draft.categories.filter(
    (category) => category.id !== categoryId,
  );
  emit("update:modelValue", draft);
};

const removeSection = (sectionId: string) => {
  const draft = clone();
  for (const category of draft.categories) {
    const index = category.sections.findIndex(
      (section) => section.id === sectionId,
    );
    if (index >= 0) {
      category.sections.splice(index, 1);
      emit("update:modelValue", draft);
      return;
    }
  }
};

const moveCategory = (categoryId: string, delta: number) => {
  const draft = clone();
  const index = draft.categories.findIndex((item) => item.id === categoryId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= draft.categories.length) return;
  const [category] = draft.categories.splice(index, 1);
  draft.categories.splice(target, 0, category!);
  emit("update:modelValue", draft);
};

const moveSection = (sectionId: string, delta: number) => {
  const draft = clone();
  for (const category of draft.categories) {
    const index = category.sections.findIndex((item) => item.id === sectionId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= category.sections.length) continue;
    const [section] = category.sections.splice(index, 1);
    category.sections.splice(target, 0, section!);
    emit("update:modelValue", draft);
    return;
  }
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
        <h2>Categories, sections and fields</h2>
        <span>Fields live directly inside this Product Type.</span>
      </div>
      <button
        type="button"
        data-testid="add-category"
        :disabled="readonly"
        @click="addCategory"
      >
        Add category
      </button>
    </header>

    <div class="pfb-canvas">
      <ProductFormCategory
        v-for="category in modelValue.categories"
        :key="category.id"
        :category="category"
        :readonly="readonly"
        :section-options="sectionOptions"
        @add-section="addSection(category.id)"
        @update-category="updateCategory(category.id, $event)"
        @update-section="updateSection"
        @remove-category="removeCategory(category.id)"
        @remove-section="removeSection"
        @move-category="moveCategory(category.id, $event)"
        @move-section="moveSection"
        @add-field="addField"
        @update-field="updateField"
        @remove-field="removeField"
        @move-field="moveField"
        @move-field-to-section="moveFieldToSection"
      />
      <div v-if="!modelValue.categories.length" class="pfb-empty pa-empty">
        <strong>No visual categories</strong>
        <span>Add a category, then organize its form into sections and fields.</span>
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
