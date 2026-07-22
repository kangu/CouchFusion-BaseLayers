<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFieldPlacement } from "../../types/schema";

defineProps<{
  placement: ProductFieldPlacement;
  definition?: ProductFieldDefinitionDocument;
  readonly?: boolean;
  sectionId: string;
  sectionOptions: Array<{ id: string; label: string }>;
}>();

const emit = defineEmits<{
  (event: "remove"): void;
  (event: "update", value: ProductFieldPlacement): void;
  (event: "move", delta: number): void;
  (event: "move-to-section", sectionId: string): void;
}>();
</script>

<template>
  <article class="pfb-placement pa-panel" :data-placement-id="placement.id">
    <span class="pfb-placement__grip" aria-hidden="true">⠿</span>
    <span class="pfb-placement__move"><button type="button" :disabled="readonly" aria-label="Move field up" @click="emit('move', -1)">↑</button><button type="button" :disabled="readonly" aria-label="Move field down" @click="emit('move', 1)">↓</button></span>
    <div class="pfb-placement__identity">
      <strong>{{ definition?.label ?? placement.fieldId }}</strong>
      <code>{{ definition?.key ?? placement.fieldId }}</code>
    </div>
    <select
      :value="placement.width"
      :disabled="readonly"
      aria-label="Field width"
      @change="emit('update', { ...placement, width: ($event.target as HTMLSelectElement).value as ProductFieldPlacement['width'] })"
    >
      <option value="full">Full</option>
      <option value="half">Half</option>
      <option value="third">Third</option>
    </select>
    <select :value="placement.scope" :disabled="readonly" aria-label="Field scope" @change="emit('update', { ...placement, scope: ($event.target as HTMLSelectElement).value as ProductFieldPlacement['scope'] })"><option value="product">Product</option><option value="sku">SKU</option></select>
    <label class="pfb-placement__flag"><input :data-testid="`placement-required-${placement.id}`" type="checkbox" :checked="placement.required ?? definition?.required" :disabled="readonly" @change="emit('update', { ...placement, required: ($event.target as HTMLInputElement).checked })" /> Required</label>
    <label class="pfb-placement__flag"><input type="checkbox" :checked="placement.visible" :disabled="readonly" @change="emit('update', { ...placement, visible: ($event.target as HTMLInputElement).checked })" /> Visible</label>
    <input class="pfb-placement__help" :value="placement.helpText ?? definition?.helpText" :disabled="readonly" aria-label="Placement help text" placeholder="Placement help" @input="emit('update', { ...placement, helpText: ($event.target as HTMLInputElement).value })" />
    <select :value="sectionId" :disabled="readonly" aria-label="Move field to section" @change="emit('move-to-section', ($event.target as HTMLSelectElement).value)"><option v-for="section in sectionOptions" :key="section.id" :value="section.id">{{ section.label }}</option></select>
    <button type="button" :disabled="readonly" :aria-label="`Remove ${definition?.label ?? placement.fieldId}`" @click="emit('remove')">×</button>
  </article>
</template>

<style scoped>
.pfb-placement { display: grid; grid-template-columns: auto auto minmax(8rem, 1fr) repeat(2, minmax(6rem, 0.65fr)) auto auto minmax(8rem, 1fr) minmax(8rem, 1fr) auto; gap: 0.6rem; align-items: center; padding: 0.75rem; }
.pfb-placement__grip { color: var(--pa-text-muted); cursor: grab; }
.pfb-placement__move { display: flex; gap: 0.2rem; }
.pfb-placement__identity { display: grid; }
.pfb-placement strong { font-size: 0.85rem; }
.pfb-placement code { color: var(--pa-text-muted); font-size: 0.7rem; }
.pfb-placement__flag { display: flex; min-height: 2.75rem; align-items: center; gap: 0.4rem; font-size: 0.8rem; }
.pfb-placement button { min-width: 2.75rem; min-height: 2.75rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); color: var(--pa-text); cursor: pointer; }
@media (max-width: 1100px) { .pfb-placement { grid-template-columns: auto auto minmax(0, 1fr) minmax(7rem, 1fr); } }
@media (max-width: 620px) { .pfb-placement { grid-template-columns: auto minmax(0, 1fr); } .pfb-placement > :is(select, input, label) { grid-column: 1 / -1; } }
</style>
