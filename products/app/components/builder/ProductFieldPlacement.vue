<script setup lang="ts">
import type { ProductFieldDefinitionDocument, ProductFieldPlacement } from "../../types/schema";

defineProps<{
  placement: ProductFieldPlacement;
  definition?: ProductFieldDefinitionDocument;
  readonly?: boolean;
}>();

const emit = defineEmits<{
  (event: "remove"): void;
  (event: "update", value: ProductFieldPlacement): void;
}>();
</script>

<template>
  <article class="pfb-placement" :data-placement-id="placement.id">
    <span class="pfb-placement__grip" aria-hidden="true">⠿</span>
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
    <span class="pfb-placement__scope">{{ placement.scope }}</span>
    <button type="button" :disabled="readonly" :aria-label="`Remove ${definition?.label ?? placement.fieldId}`" @click="emit('remove')">×</button>
  </article>
</template>

<style scoped>
.pfb-placement{display:grid;grid-template-columns:1.5rem minmax(0,1fr) 5rem 4rem 2rem;gap:.6rem;align-items:center;border:1px solid #ddd5ca;background:#fffdf8;padding:.7rem}.pfb-placement__grip{color:#aaa094;cursor:grab}.pfb-placement__identity{display:grid}.pfb-placement strong{font:700 .82rem/1.2 "IBM Plex Sans",sans-serif}.pfb-placement code{color:#8c8174;font-size:.64rem}.pfb-placement select{border:0;border-bottom:1px solid #c8beb1;background:transparent;font-size:.72rem}.pfb-placement__scope{color:#d9480f;font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.pfb-placement button{border:0;background:transparent;color:#a13d20;font-size:1.15rem;cursor:pointer}
</style>
