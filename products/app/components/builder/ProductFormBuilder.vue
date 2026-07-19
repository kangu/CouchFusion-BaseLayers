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
  <section class="pfb-builder" :class="{ 'pfb-builder--readonly': readonly }">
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
      <div v-if="!modelValue.categories.length" class="pfb-empty"><strong>No visual categories</strong><span>Start with a category, then divide it into purposeful sections.</span></div>
    </div>
  </section>
</template>

<style scoped>
.pfb-builder{--ink:#27221d;--paper:#f2ece2;--proof:#d9480f;color:var(--ink);font-family:"IBM Plex Sans",sans-serif}.pfb-builder__masthead{display:flex;justify-content:space-between;align-items:end;border-bottom:2px solid var(--ink);padding-bottom:1rem}.pfb-builder__masthead p{margin:0;color:var(--proof);font-size:.64rem;font-weight:800;letter-spacing:.15em;text-transform:uppercase}.pfb-builder__masthead h2{margin:.25rem 0;font:500 2.6rem/.95 Georgia,serif;letter-spacing:-.04em}.pfb-builder__masthead span{color:#817569;font-size:.78rem}.pfb-builder__masthead button,.pfb-fragments button{border:1px solid var(--ink);background:var(--ink);color:#fffaf1;padding:.65rem .8rem;font-size:.68rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}.pfb-fragments{display:flex;align-items:center;gap:.5rem;border-bottom:1px solid #d6ccbe;padding:.8rem 0}.pfb-fragments>span{margin-right:auto;color:#83776a;font-size:.65rem;font-weight:800;text-transform:uppercase}.pfb-fragments button{background:transparent;color:var(--ink);padding:.45rem .6rem}.pfb-canvas{display:grid;gap:1rem;padding:1rem 0}.pfb-empty{display:grid;gap:.4rem;border:1px dashed #baad9d;background:var(--paper);padding:3rem;text-align:center}.pfb-empty strong{font:600 1.3rem/1 Georgia,serif}.pfb-empty span{color:#83776a;font-size:.78rem}.pfb-builder--readonly{opacity:.82}.pfb-builder button:disabled{opacity:.4;cursor:not-allowed}
</style>
