<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFormSection } from "../../types/schema";
import ProductFieldPlacement from "./ProductFieldPlacement.vue";

defineProps<{
  section: ProductFormSection;
  definitions: ProductFieldDefinitionDocument[];
  placedFieldIds: string[];
  readonly?: boolean;
}>();

const emit = defineEmits<{
  (event: "add-field", fieldId: string): void;
  (event: "remove-placement", placementId: string): void;
  (event: "update-placement", placement: ProductFormSection["placements"][number]): void;
}>();
</script>

<template>
  <section class="pfb-section">
    <header><div><span>Section</span><h4>{{ section.title }}</h4></div><small>{{ section.placements.length }} fields</small></header>
    <div class="pfb-placement-list">
      <ProductFieldPlacement
        v-for="placement in section.placements"
        :key="placement.id"
        :placement="placement"
        :definition="definitions.find(item => item.id === placement.fieldId)"
        :readonly="readonly"
        @remove="emit('remove-placement', placement.id)"
        @update="emit('update-placement', $event)"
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
</style>
