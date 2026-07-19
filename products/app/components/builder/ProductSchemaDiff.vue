<script setup lang="ts">
import { computed } from "vue";
import type { ProductFormLayout } from "../../types/schema";
import { listPlacedProductFieldIds } from "../../utils/form-builder";

const props = defineProps<{ before?: ProductFormLayout; after: ProductFormLayout }>();
const addedFields = computed(() => {
  const before = new Set(props.before ? listPlacedProductFieldIds(props.before) : []);
  return listPlacedProductFieldIds(props.after).filter((id) => !before.has(id));
});
const removedFields = computed(() => {
  const after = new Set(listPlacedProductFieldIds(props.after));
  return (props.before ? listPlacedProductFieldIds(props.before) : []).filter((id) => !after.has(id));
});
</script>

<template>
  <aside class="pfb-diff"><span>Draft delta</span><strong>+{{ addedFields.length }}</strong><small>added</small><strong>−{{ removedFields.length }}</strong><small>removed</small></aside>
</template>

<style scoped>.pfb-diff{display:flex;align-items:baseline;gap:.5rem;border-top:2px solid #29241f;padding:.7rem 0;color:#766b5f;font-size:.68rem;text-transform:uppercase;letter-spacing:.08em}.pfb-diff strong{color:#d9480f;font:600 1.25rem/1 Georgia,serif}.pfb-diff span{margin-right:auto;font-weight:800}</style>
