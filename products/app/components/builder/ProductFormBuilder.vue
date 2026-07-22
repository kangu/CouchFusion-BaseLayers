<script setup lang="ts">
import { computed } from "vue";
import type { ProductFieldDefinitionDocument, ProductFieldPlacement, ProductFormFragmentDocument, ProductFormLayout } from "../../types/schema";
import { cloneProductFormLayout, insertProductFormFragment, listPlacedProductFieldIds, moveProductFieldPlacement } from "../../utils/form-builder";
import ProductFormCategory from "./ProductFormCategory.vue";

const props = withDefaults(defineProps<{
  modelValue: ProductFormLayout;
  definitions: ProductFieldDefinitionDocument[];
  fragments?: ProductFormFragmentDocument[];
  readonly?: boolean;
}>(), { fragments: () => [], readonly: false });

const emit = defineEmits<{ (event: "update:modelValue", value: ProductFormLayout): void }>();
const placedFieldIds = computed(() => listPlacedProductFieldIds(props.modelValue));
const sectionOptions = computed(() => props.modelValue.categories.flatMap((category) =>
  category.sections.map((section) => ({ id: section.id, label: `${category.title} / ${section.title}` })),
));
const clone = () => cloneProductFormLayout(props.modelValue);

const addCategory = () => {
  const draft = clone();
  const index = draft.categories.length + 1;
  draft.categories.push({ id: `category-${index}`, title: `Category ${index}`, description: "", sections: [] });
  emit("update:modelValue", draft);
};
const addSection = (categoryId: string) => {
  const draft = clone();
  const category = draft.categories.find((item) => item.id === categoryId);
  if (!category) return;
  const index = draft.categories.flatMap((item) => item.sections).length + 1;
  category.sections.push({ id: `section-${index}`, title: `Section ${index}`, description: "", placements: [] });
  emit("update:modelValue", draft);
};
const updateCategory = (categoryId: string, patch: { title?: string; description?: string }) => {
  const draft = clone();
  const category = draft.categories.find((item) => item.id === categoryId);
  if (!category) return;
  Object.assign(category, patch);
  emit("update:modelValue", draft);
};
const updateSection = (sectionId: string, patch: { title?: string; description?: string }) => {
  const draft = clone();
  for (const category of draft.categories) {
    const section = category.sections.find((item) => item.id === sectionId);
    if (section) Object.assign(section, patch);
  }
  emit("update:modelValue", draft);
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
const movePlacement = (placementId: string, delta: number) => {
  const draft = clone();
  for (const category of draft.categories) for (const section of category.sections) {
    const index = section.placements.findIndex((item) => item.id === placementId);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= section.placements.length) continue;
    const [placement] = section.placements.splice(index, 1);
    section.placements.splice(target, 0, placement!);
    emit("update:modelValue", draft);
    return;
  }
};
const movePlacementToSection = (placementId: string, sectionId: string) =>
  emit("update:modelValue", moveProductFieldPlacement(props.modelValue, placementId, sectionId));
const addField = (sectionId: string, fieldId: string) => {
  if (placedFieldIds.value.includes(fieldId)) return;
  const draft = clone();
  for (const category of draft.categories) {
    const section = category.sections.find((item) => item.id === sectionId);
    if (!section) continue;
    const definition = props.definitions.find((item) => item.id === fieldId);
    const scope = definition?.scope === "sku" ? "sku" : "product";
    section.placements.push({ id: `placement-${fieldId}`, fieldId, scope, width: "full", visible: true });
    emit("update:modelValue", draft);
    return;
  }
};
const removePlacement = (placementId: string) => {
  const draft = clone();
  for (const category of draft.categories) for (const section of category.sections) section.placements = section.placements.filter((item) => item.id !== placementId);
  emit("update:modelValue", draft);
};
const updatePlacement = (placement: ProductFieldPlacement) => {
  const draft = clone();
  for (const category of draft.categories) for (const section of category.sections) {
    const index = section.placements.findIndex((item) => item.id === placement.id);
    if (index >= 0) section.placements[index] = placement;
  }
  emit("update:modelValue", draft);
};
const insertFragment = (fragment: ProductFormFragmentDocument) => emit("update:modelValue", insertProductFormFragment(props.modelValue, fragment));
</script>

<template>
  <section class="pfb-builder pa-card" :class="{ 'pfb-builder--readonly': readonly }">
    <header class="pfb-builder__masthead">
      <div><p>Schema composition desk</p><h2>Product form</h2><span>Category → section → field placement</span></div>
      <button type="button" data-testid="add-category" :disabled="readonly" @click="addCategory">Add category</button>
    </header>
    <nav v-if="fragments.length" class="pfb-fragments" aria-label="Reusable form fragments">
      <span>Insert fragment</span>
      <button v-for="fragment in fragments" :key="fragment.id" type="button" :disabled="readonly" :data-testid="`insert-fragment-${fragment.id}`" @click="insertFragment(fragment)">{{ fragment.name }}</button>
    </nav>
    <div class="pfb-canvas">
      <ProductFormCategory
        v-for="category in modelValue.categories"
        :key="category.id"
        :category="category"
        :definitions="definitions"
        :placed-field-ids="placedFieldIds"
        :readonly="readonly"
        :section-options="sectionOptions"
        @add-section="addSection(category.id)"
        @update-category="updateCategory(category.id, $event)"
        @update-section="updateSection"
        @move-category="moveCategory(category.id, $event)"
        @move-section="moveSection"
        @move-placement="movePlacement"
        @move-placement-to-section="movePlacementToSection"
        @add-field="addField"
        @remove-placement="removePlacement"
        @update-placement="updatePlacement"
      />
      <div v-if="!modelValue.categories.length" class="pfb-empty pa-empty"><strong>No visual categories</strong><span>Start with a category, then divide it into purposeful sections.</span></div>
    </div>
  </section>
</template>

<style scoped>
.pfb-builder { display: grid; gap: 1rem; }
.pfb-builder__masthead { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.pfb-builder__masthead p { margin: 0; color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.pfb-builder__masthead h2 { margin: 0.2rem 0; font-size: 1.5rem; line-height: 1.2; }
.pfb-builder__masthead span, .pfb-empty span { color: var(--pa-text-muted); font-size: 0.875rem; }
.pfb-builder__masthead button, .pfb-fragments button { min-height: 2.75rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: 0.6rem 0.8rem; color: var(--pa-text); font: inherit; font-size: 0.875rem; font-weight: 700; cursor: pointer; }
.pfb-builder__masthead button { border-color: var(--pa-accent); background: var(--pa-accent); color: white; }
.pfb-fragments { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; padding: 0.75rem; border-radius: var(--pa-radius); background: var(--pa-surface-muted); }
.pfb-fragments > span { margin-right: auto; color: var(--pa-text-muted); font-size: 0.75rem; font-weight: 700; }
.pfb-canvas { display: grid; gap: 1rem; }
.pfb-empty { gap: 0.4rem; }
.pfb-empty strong { font-size: 1.1rem; }
.pfb-builder--readonly { opacity: 0.82; }
.pfb-builder button:disabled { cursor: not-allowed; opacity: 0.45; }
@media (max-width: 700px) { .pfb-builder__masthead { align-items: stretch; flex-direction: column; } }
</style>
