<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFormSection } from "../../types/schema";
import ProductFieldPlacement from "./ProductFieldPlacement.vue";

defineProps<{
  section: ProductFormSection;
  definitions: ProductFieldDefinitionDocument[];
  placedFieldIds: string[];
  readonly?: boolean;
  sectionOptions: Array<{ id: string; label: string }>;
}>();

const emit = defineEmits<{
  (event: "add-field", fieldId: string): void;
  (event: "remove-placement", placementId: string): void;
  (event: "update-placement", placement: ProductFormSection["placements"][number]): void;
  (event: "update-section", patch: { title?: string; description?: string }): void;
  (event: "move-section", delta: number): void;
  (event: "move-placement", value: [string, number]): void;
  (event: "move-placement-to-section", value: [string, string]): void;
}>();
</script>

<template>
  <section class="pfb-section pa-card">
    <header><div class="pfb-section__identity"><span>Section</span><input :value="section.title" :disabled="readonly" aria-label="Section title" @input="emit('update-section', { title: ($event.target as HTMLInputElement).value })" /><input :value="section.description" :disabled="readonly" aria-label="Section description" placeholder="Section guidance" @input="emit('update-section', { description: ($event.target as HTMLInputElement).value })" /></div><div><button type="button" :disabled="readonly" aria-label="Move section up" @click="emit('move-section', -1)">↑</button><button type="button" :disabled="readonly" aria-label="Move section down" @click="emit('move-section', 1)">↓</button><small>{{ section.placements.length }} fields</small></div></header>
    <div class="pfb-placement-list">
      <ProductFieldPlacement
        v-for="placement in section.placements"
        :key="placement.id"
        :placement="placement"
        :definition="definitions.find(item => item.id === placement.fieldId)"
        :readonly="readonly"
        :section-options="sectionOptions"
        :section-id="section.id"
        @remove="emit('remove-placement', placement.id)"
        @update="emit('update-placement', $event)"
        @move="emit('move-placement', [placement.id, $event])"
        @move-to-section="emit('move-placement-to-section', [placement.id, $event])"
      />
    </div>
    <div class="pfb-field-palette">
      <button
        v-for="definition in definitions"
        :key="definition.id"
        type="button"
        :data-testid="`add-field-${definition.id}-${section.id}`"
        :disabled="readonly || placedFieldIds.includes(definition.id)"
        @click="emit('add-field', definition.id)"
      >
        + {{ definition.label }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.pfb-section { display: grid; gap: 0.85rem; padding: 1rem; box-shadow: none; }
.pfb-section > header { display: flex; align-items: flex-end; justify-content: space-between; gap: 1rem; }
.pfb-section > header > div:last-child { display: flex; align-items: center; gap: 0.35rem; }
.pfb-section header span { color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.pfb-section header button, .pfb-field-palette button { min-height: 2.75rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: 0.5rem 0.65rem; color: var(--pa-text); cursor: pointer; }
.pfb-section small { color: var(--pa-text-muted); font-size: 0.75rem; }
.pfb-section__identity { display: grid; flex: 1; gap: 0.4rem; min-width: 0; }
.pfb-section__identity input:first-of-type { font-weight: 700; }
.pfb-placement-list { display: grid; gap: 0.55rem; }
.pfb-field-palette { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.pfb-field-palette button:disabled { cursor: not-allowed; opacity: 0.4; }
@media (max-width: 700px) { .pfb-section > header { align-items: stretch; flex-direction: column; } }
</style>
