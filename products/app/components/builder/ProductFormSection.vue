<script setup lang="ts">
import { ref } from "vue";
import type {
  ProductCoreFieldType,
  ProductTypeField,
  ProductTypeFormSection,
} from "../../types/schema";
import { productCoreFieldMetadata } from "../../utils/product-type-fields";
import ProductTypeFieldEditor from "./ProductTypeFieldEditor.vue";

defineProps<{
  section: ProductTypeFormSection;
  readonly?: boolean;
  sectionOptions: Array<{ id: string; label: string }>;
}>();

const emit = defineEmits<{
  (event: "update-section", patch: { title?: string; description?: string }): void;
  (event: "remove-section"): void;
  (event: "move-section", delta: number): void;
  (event: "add-field", fieldType: ProductCoreFieldType): void;
  (event: "update-field", field: ProductTypeField): void;
  (event: "remove-field", fieldId: string): void;
  (event: "move-field", value: [string, number]): void;
  (event: "move-field-to-section", value: [string, string]): void;
}>();

const selectedFieldType = ref<ProductCoreFieldType>("text");
</script>

<template>
  <section class="pfb-section pa-card">
    <header class="pfb-section__header">
      <div class="pfb-section__identity">
        <span>Section</span>
        <input
          :value="section.title"
          :disabled="readonly"
          aria-label="Section title"
          @input="emit('update-section', { title: ($event.target as HTMLInputElement).value })"
        >
        <input
          :value="section.description"
          :disabled="readonly"
          aria-label="Section description"
          placeholder="Optional section guidance"
          @input="emit('update-section', { description: ($event.target as HTMLInputElement).value })"
        >
      </div>
      <div class="pfb-section__actions">
        <span>{{ section.fields.length }} fields</span>
        <button type="button" :disabled="readonly" aria-label="Move section up" @click="emit('move-section', -1)">↑</button>
        <button type="button" :disabled="readonly" aria-label="Move section down" @click="emit('move-section', 1)">↓</button>
        <button type="button" class="danger" :disabled="readonly" :data-testid="`remove-section-${section.id}`" @click="emit('remove-section')">Remove</button>
      </div>
    </header>

    <div class="pfb-field-list">
      <ProductTypeFieldEditor
        v-for="field in section.fields"
        :key="field.id"
        :field="field"
        :section-id="section.id"
        :section-options="sectionOptions"
        :readonly="readonly"
        @update="emit('update-field', $event)"
        @remove="emit('remove-field', field.id)"
        @move="emit('move-field', [field.id, $event])"
        @move-to-section="emit('move-field-to-section', [field.id, $event])"
      />
    </div>

    <div class="pfb-field-add">
      <label>
        <span>Core field type</span>
        <select
          v-model="selectedFieldType"
          :disabled="readonly"
          :data-testid="`field-type-${section.id}`"
        >
          <option
            v-for="(metadata, fieldType) in productCoreFieldMetadata"
            :key="fieldType"
            :value="fieldType"
          >
            {{ metadata.label }}
          </option>
        </select>
      </label>
      <button
        type="button"
        :disabled="readonly"
        :data-testid="`add-field-${section.id}`"
        @click="emit('add-field', selectedFieldType)"
      >
        Add field
      </button>
    </div>
  </section>
</template>

<style scoped>
.pfb-section { display: grid; gap: 1rem; padding: 1rem; box-shadow: none; }
.pfb-section__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.pfb-section__identity { display: grid; flex: 1; gap: .4rem; min-width: 0; }
.pfb-section__identity span { color: var(--pa-accent); font-size: .72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; }
.pfb-section__identity input:first-of-type { font-weight: 700; }
.pfb-section__actions { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; }
.pfb-section__actions > span { color: var(--pa-text-muted); font-size: .75rem; }
.pfb-section button { min-height: 2.6rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: .5rem .7rem; color: var(--pa-text); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.pfb-section button.danger { color: var(--pa-danger); }
.pfb-field-list { display: grid; gap: .75rem; }
.pfb-field-add { display: grid; grid-template-columns: minmax(12rem, 1fr) auto; gap: .65rem; align-items: end; border: 1px dashed var(--pa-border-strong); border-radius: var(--pa-radius-sm); padding: .75rem; }
.pfb-field-add label { display: grid; gap: .35rem; }
.pfb-field-add label span { color: var(--pa-text); font-size: .75rem; font-weight: 700; }
.pfb-field-add button { border-color: var(--pa-accent); background: var(--pa-accent); color: #fff; }
@media (max-width: 700px) {
  .pfb-section__header { flex-direction: column; }
  .pfb-field-add { grid-template-columns: minmax(0, 1fr); }
}
</style>
