<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFormCategory } from "../../types/schema";
import ProductFormSection from "./ProductFormSection.vue";

defineProps<{
  category: ProductFormCategory;
  definitions: ProductFieldDefinitionDocument[];
  placedFieldIds: string[];
  readonly?: boolean;
}>();

const emit = defineEmits<{
  (event: "add-section"): void;
  (event: "add-field", sectionId: string, fieldId: string): void;
  (event: "remove-placement", placementId: string): void;
  (event: "update-placement", placement: ProductFormCategory["sections"][number]["placements"][number]): void;
}>();
</script>

<template>
  <article class="pfb-category">
    <header class="pfb-category__header">
      <div><span>Visual category</span><h3>{{ category.title }}</h3><p>{{ category.description }}</p></div>
      <button type="button" :disabled="readonly" :data-testid="`add-section-${category.id}`" @click="emit('add-section')">Add section</button>
    </header>
    <ProductFormSection
      v-for="section in category.sections"
      :key="section.id"
      :section="section"
      :definitions="definitions"
      :placed-field-ids="placedFieldIds"
      :readonly="readonly"
      @add-field="emit('add-field', section.id, $event)"
      @remove-placement="emit('remove-placement', $event)"
      @update-placement="emit('update-placement', $event)"
    />
    <p v-if="!category.sections.length" class="pfb-category__empty">Add a section to begin arranging fields.</p>
  </article>
</template>

<style scoped>
.pfb-category{border:1px solid #d8cec0;background:#f9f5ed;padding:1.15rem}.pfb-category__header{display:flex;justify-content:space-between;gap:1rem;align-items:start}.pfb-category__header span{color:#d9480f;font-size:.6rem;font-weight:800;letter-spacing:.15em;text-transform:uppercase}.pfb-category h3{margin:.25rem 0 0;font:600 1.35rem/1 Georgia,serif}.pfb-category p{margin:.4rem 0;color:#83786b;font-size:.78rem}.pfb-category button{border:1px solid #2a2520;background:#2a2520;color:#fffaf0;padding:.55rem .7rem;font-size:.66rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}.pfb-category__empty{border:1px dashed #c9beaf;padding:1rem;text-align:center}
</style>
