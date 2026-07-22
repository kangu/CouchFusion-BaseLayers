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
  <article class="pfb-category pa-panel">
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
    <p v-if="!category.sections.length" class="pfb-category__empty pa-empty">Add a section to begin arranging fields.</p>
  </article>
</template>

<style scoped>
.pfb-category { display: grid; gap: 1rem; }
.pfb-category__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.pfb-category__identity { display: grid; flex: 1; gap: 0.5rem; min-width: 0; }
.pfb-category__header span { color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.pfb-category__identity input { font-size: 1.1rem; font-weight: 700; }
.pfb-category__identity textarea { min-height: 4.5rem; }
.pfb-category__actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.pfb-category button { min-height: 2.75rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: 0.55rem 0.7rem; color: var(--pa-text); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
.pfb-category__empty { min-height: 5rem; margin: 0; }
@media (max-width: 700px) { .pfb-category__header { flex-direction: column; } .pfb-category__actions { width: 100%; } }
</style>
