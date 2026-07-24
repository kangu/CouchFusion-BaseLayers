<script setup lang="ts">
import type {
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeFormCategory,
} from "../../types/schema";
import ProductFormSection from "./ProductFormSection.vue";

defineProps<{
  category: ProductTypeFormCategory;
  readonly?: boolean;
  sectionOptions: Array<{ id: string; label: string }>;
}>();

const emit = defineEmits<{
  (event: "add-section"): void;
  (event: "update-category", patch: { title?: string; description?: string }): void;
  (event: "update-section", sectionId: string, patch: { title?: string; description?: string }): void;
  (event: "remove-category"): void;
  (event: "remove-section", sectionId: string): void;
  (event: "move-category", delta: number): void;
  (event: "move-section", sectionId: string, delta: number): void;
  (event: "add-field", sectionId: string, fieldType: ProductCoreFieldType): void;
  (event: "update-field", field: ProductTypeField): void;
  (event: "remove-field", fieldId: string): void;
  (event: "move-field", fieldId: string, delta: number): void;
  (event: "move-field-to-section", fieldId: string, sectionId: string): void;
}>();
</script>

<template>
  <article class="pfb-category pa-panel">
    <header class="pfb-category__header">
      <div class="pfb-category__identity">
        <span>Visual category</span>
        <input
          :data-testid="`category-title-${category.id}`"
          :value="category.title"
          :disabled="readonly"
          aria-label="Category title"
          @input="emit('update-category', { title: ($event.target as HTMLInputElement).value })"
        >
        <textarea
          :value="category.description"
          :disabled="readonly"
          aria-label="Category description"
          placeholder="Optional category guidance"
          @input="emit('update-category', { description: ($event.target as HTMLTextAreaElement).value })"
        />
      </div>
      <div class="pfb-category__actions">
        <button type="button" :disabled="readonly" aria-label="Move category up" @click="emit('move-category', -1)">↑</button>
        <button type="button" :disabled="readonly" aria-label="Move category down" @click="emit('move-category', 1)">↓</button>
        <button type="button" :disabled="readonly" :data-testid="`add-section-${category.id}`" @click="emit('add-section')">Add section</button>
        <button type="button" class="danger" :disabled="readonly" :data-testid="`remove-category-${category.id}`" @click="emit('remove-category')">Remove</button>
      </div>
    </header>

    <ProductFormSection
      v-for="section in category.sections"
      :key="section.id"
      :section="section"
      :readonly="readonly"
      :section-options="sectionOptions"
      @update-section="emit('update-section', section.id, $event)"
      @remove-section="emit('remove-section', section.id)"
      @move-section="emit('move-section', section.id, $event)"
      @add-field="emit('add-field', section.id, $event)"
      @update-field="emit('update-field', $event)"
      @remove-field="emit('remove-field', $event)"
      @move-field="emit('move-field', $event[0], $event[1])"
      @move-field-to-section="emit('move-field-to-section', $event[0], $event[1])"
    />

    <p v-if="!category.sections.length" class="pfb-category__empty pa-empty">
      Add a section to begin arranging fields.
    </p>
  </article>
</template>

<style scoped>
.pfb-category { display: grid; gap: 1rem; }
.pfb-category__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.pfb-category__identity { display: grid; flex: 1; gap: .5rem; min-width: 0; }
.pfb-category__header span { color: var(--pa-accent); font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; }
.pfb-category__identity input { font-size: 1.05rem; font-weight: 700; }
.pfb-category__identity textarea { min-height: 4rem; }
.pfb-category__actions { display: flex; flex-wrap: wrap; gap: .4rem; }
.pfb-category button { min-height: 2.6rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: .5rem .7rem; color: var(--pa-text); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.pfb-category button.danger { color: var(--pa-danger); }
.pfb-category__empty { min-height: 5rem; margin: 0; }
@media (max-width: 700px) {
  .pfb-category__header { flex-direction: column; }
  .pfb-category__actions { width: 100%; }
}
</style>
