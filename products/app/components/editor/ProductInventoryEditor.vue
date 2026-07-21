<script setup lang="ts">
import { ref, watch } from "vue";
import type { ProductInventoryDocument } from "../../types/products";

const props = defineProps<{ inventory: ProductInventoryDocument; disabled?: boolean }>();
const emit = defineEmits<{
  (event: "save", value: { skuId: string; available: number; expectedRevision?: string }): void;
}>();
const available = ref(props.inventory.available);
watch(() => props.inventory, (inventory) => { available.value = inventory.available; });
const save = () => emit("save", {
  skuId: props.inventory.skuId,
  available: Math.max(0, Math.trunc(Number(available.value))),
  expectedRevision: props.inventory._rev,
});
</script>

<template>
  <div class="pe-inventory">
    <label>
      <span>Available stock</span>
      <input
        v-model.number="available"
        type="number"
        min="0"
        step="1"
        :disabled="disabled"
        :data-testid="`inventory-available-${inventory.skuId}`"
      >
    </label>
    <span class="pe-reserved">{{ inventory.reserved }} reserved</span>
    <button
      type="button"
      :disabled="disabled || available < 0 || !Number.isInteger(available)"
      :data-testid="`save-inventory-${inventory.skuId}`"
      @click="save"
    >
      Save stock
    </button>
  </div>
</template>

<style scoped>
.pe-inventory{display:grid;grid-template-columns:minmax(8rem,1fr) auto auto;align-items:end;gap:.75rem;border-top:1px dashed #d8d0c4;margin-top:1rem;padding-top:.85rem}.pe-inventory label{display:grid;gap:.35rem}.pe-inventory label span,.pe-reserved{color:#807568;font-size:.62rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase}.pe-inventory input{width:100%;box-sizing:border-box;border:0;border-bottom:1px solid #cfc5b8;background:transparent;padding:.4rem 0}.pe-inventory button{min-height:2.5rem;border:1px solid #29241f;background:#29241f;color:#fffaf1;padding:.55rem .75rem;font-size:.65rem;font-weight:800;text-transform:uppercase;letter-spacing:.07em}.pe-inventory button:disabled{opacity:.45}@media(max-width:640px){.pe-inventory{grid-template-columns:1fr}.pe-inventory button{width:100%}}
</style>
