<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFormCategory } from "../../types/schema";
import ProductFormSection from "./ProductFormSection.vue";

defineProps<{
  category: ProductFormCategory;
  definitions: ProductFieldDefinitionDocument[];
  placedFieldIds: string[];
  readonly?: boolean;
  sectionOptions: Array<{ id: string; label: string }>;
}>();

const emit = defineEmits<{
  (event: "add-section"): void;
  (event: "add-field", sectionId: string, fieldId: string): void;
  (event: "remove-placement", placementId: string): void;
  (event: "update-placement", placement: ProductFormCategory["sections"][number]["placements"][number]): void;
  (event: "update-category", patch: { title?: string; description?: string }): void;
  (event: "update-section", sectionId: string, patch: { title?: string; description?: string }): void;
  (event: "move-category", delta: number): void;
  (event: "move-section", sectionId: string, delta: number): void;
  (event: "move-placement", placementId: string, delta: number): void;
  (event: "move-placement-to-section", placementId: string, sectionId: string): void;
}>();
</script>

<template>
  <article class="pfb-category">
    <header class="pfb-category__header">
      <div class="pfb-category__identity">
        <span>Visual category</span>
        <input :data-testid="`category-title-${category.id}`" :value="category.title" :disabled="readonly" aria-label="Category title" @input="emit('update-category', { title: ($event.target as HTMLInputElement).value })" />
        <textarea :value="category.description" :disabled="readonly" aria-label="Category description" @input="emit('update-category', { description: ($event.target as HTMLTextAreaElement).value })" />
      </div>
      <div class="pfb-category__actions"><button type="button" :disabled="readonly" aria-label="Move category up" @click="emit('move-category', -1)">↑</button><button type="button" :disabled="readonly" aria-label="Move category down" @click="emit('move-category', 1)">↓</button><button type="button" :disabled="readonly" :data-testid="`add-section-${category.id}`" @click="emit('add-section')">Add section</button></div>
    </header>
    <ProductFormSection
      v-for="section in category.sections"
      :key="section.id"
      :section="section"
      :definitions="definitions"
      :placed-field-ids="placedFieldIds"
      :readonly="readonly"
      :section-options="sectionOptions"
      @add-field="emit('add-field', section.id, $event)"
      @remove-placement="emit('remove-placement', $event)"
      @update-placement="emit('update-placement', $event)"
      @update-section="emit('update-section', section.id, $event)"
      @move-section="emit('move-section', section.id, $event)"
      @move-placement="emit('move-placement', $event[0], $event[1])"
      @move-placement-to-section="emit('move-placement-to-section', $event[0], $event[1])"
    />
    <p v-if="!category.sections.length" class="pfb-category__empty">Add a section to begin arranging fields.</p>
  </article>
</template>

<style scoped>
.pfb-category{border:1px solid #d8cec0;background:#f9f5ed;padding:1.15rem}.pfb-category__header{display:flex;justify-content:space-between;gap:1rem;align-items:start}.pfb-category__header span{color:#d9480f;font-size:.6rem;font-weight:800;letter-spacing:.15em;text-transform:uppercase}.pfb-category h3{margin:.25rem 0 0;font:600 1.35rem/1 Georgia,serif}.pfb-category p{margin:.4rem 0;color:#83786b;font-size:.78rem}.pfb-category button{border:1px solid #2a2520;background:#2a2520;color:#fffaf0;padding:.55rem .7rem;font-size:.66rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}.pfb-category__empty{border:1px dashed #c9beaf;padding:1rem;text-align:center}
.pfb-category__identity{display:grid;gap:.35rem;min-width:min(28rem,70vw)}.pfb-category__identity input,.pfb-category__identity textarea{border:0;border-bottom:1px solid #c9beaf;background:transparent;padding:.35rem 0;color:#27221d}.pfb-category__identity input{font:600 1.35rem/1 Georgia,serif}.pfb-category__identity textarea{min-height:2.5rem;resize:vertical;font-size:.78rem}
.pfb-category__actions{display:flex;gap:.35rem}.pfb-category__actions button:first-child,.pfb-category__actions button:nth-child(2){padding:.45rem}
</style>
