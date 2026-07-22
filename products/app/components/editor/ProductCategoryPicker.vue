<script setup lang="ts">
import type { ProductCategoryNode } from "../../utils/category-tree";

defineProps<{
  modelValue: string[];
  categories: ProductCategoryNode[];
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: string[]): void;
}>();

const toggle = (id: string, checked: boolean, current: string[]) => {
  const next = new Set(current);
  if (checked) next.add(id);
  else next.delete(id);
  emit("update:modelValue", Array.from(next));
};
</script>

<template>
  <fieldset class="pe-category-picker pa-panel" :disabled="disabled">
    <legend>Storefront categories</legend>
    <template v-for="root in categories" :key="root.id">
      <label class="pe-category-option">
        <input
          type="checkbox"
          :checked="modelValue.includes(root.id)"
          @change="toggle(root.id, ($event.target as HTMLInputElement).checked, modelValue)"
        />
        <span>{{ root.name }}</span>
      </label>
      <label
        v-for="child in root.children"
        :key="child.id"
        class="pe-category-option pe-category-option--child"
      >
        <input
          type="checkbox"
          :checked="modelValue.includes(child.id)"
          @change="toggle(child.id, ($event.target as HTMLInputElement).checked, modelValue)"
        />
        <span>{{ child.name }}</span>
      </label>
    </template>
    <p v-if="!categories.length" class="pe-category-empty">No categories configured.</p>
  </fieldset>
</template>

<style scoped>
.pe-category-picker { display: grid; gap: 0.55rem; margin: 0; padding: 0.75rem; }
.pe-category-picker legend { padding: 0 0.25rem; color: var(--pa-text); font-size: 0.8rem; font-weight: 700; }
.pe-category-option { display: flex; min-height: 2.75rem; align-items: center; gap: 0.6rem; color: var(--pa-text); font-size: 0.875rem; font-weight: 500; }
.pe-category-option--child { padding-left: 1.25rem; color: var(--pa-text-muted); }
.pe-category-empty { margin: 0; color: var(--pa-text-muted); font-size: 0.82rem; }
</style>
