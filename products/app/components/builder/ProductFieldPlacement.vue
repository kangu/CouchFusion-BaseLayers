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
  <article class="pfb-placement" :data-placement-id="placement.id">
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
.pfb-placement{display:grid;grid-template-columns:1.2rem 2.5rem minmax(8rem,1fr) 5rem 5rem auto auto minmax(8rem,1fr) minmax(8rem,1fr) 2rem;gap:.6rem;align-items:center;border:1px solid #ddd5ca;background:#fffdf8;padding:.7rem}.pfb-placement__grip{color:#aaa094;cursor:grab}.pfb-placement__move{display:flex}.pfb-placement__move button{font-size:.7rem;color:#61574d}.pfb-placement__identity{display:grid}.pfb-placement strong{font:700 .82rem/1.2 "IBM Plex Sans",sans-serif}.pfb-placement code{color:#8c8174;font-size:.64rem}.pfb-placement select,.pfb-placement__help{border:0;border-bottom:1px solid #c8beb1;background:transparent;font-size:.72rem}.pfb-placement__flag{display:flex;gap:.25rem;align-items:center;font-size:.64rem}.pfb-placement button{border:0;background:transparent;color:#a13d20;font-size:1.15rem;cursor:pointer}
</style>
