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
  <section class="pfb-section">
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
.pfb-section{border-top:1px dashed #cfc5b8;padding:1rem 0}.pfb-section>header{display:flex;justify-content:space-between;align-items:end;margin-bottom:.8rem}.pfb-section header span{color:#d9480f;font-size:.58rem;font-weight:800;letter-spacing:.13em;text-transform:uppercase}.pfb-section h4{margin:.15rem 0 0;font:600 1rem/1.1 Georgia,serif}.pfb-section small{color:#8a7f72;font-size:.68rem}.pfb-placement-list{display:grid;gap:.45rem}.pfb-field-palette{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.7rem}.pfb-field-palette button{border:1px solid #cec3b5;background:transparent;padding:.4rem .55rem;color:#62594f;font-size:.66rem;cursor:pointer}.pfb-field-palette button:disabled{opacity:.35;cursor:not-allowed}
.pfb-section__identity{display:grid;gap:.25rem;min-width:18rem}.pfb-section__identity input{border:0;border-bottom:1px solid #d2c8bb;background:transparent;padding:.25rem 0}.pfb-section__identity input:first-of-type{font:600 1rem/1.1 Georgia,serif}
</style>
