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
  <div class="pe-inventory pa-panel">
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
.pe-inventory { display: grid; grid-template-columns: minmax(8rem, 1fr) auto auto; align-items: end; gap: 0.75rem; margin-top: 1rem; padding: 0.75rem; }
.pe-inventory label { display: grid; gap: 0.35rem; }
.pe-inventory label span, .pe-reserved { color: var(--pa-text-muted); font-size: 0.75rem; font-weight: 650; }
.pe-inventory button { min-height: 2.75rem; border: 1px solid var(--pa-accent); border-radius: var(--pa-radius-sm); background: var(--pa-accent); padding: 0.55rem 0.75rem; color: #fff; font: inherit; font-size: 0.8rem; font-weight: 700; }
.pe-inventory button:disabled { opacity: 0.45; }
@media(max-width:640px) { .pe-inventory { grid-template-columns: minmax(0, 1fr); } .pe-inventory button { width: 100%; } }
</style>
