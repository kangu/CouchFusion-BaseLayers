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
  <fieldset class="pe-category-picker" :disabled="disabled">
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
.pe-category-picker { display: grid; gap: .55rem; margin: 0; border: 0; padding: 0; }
.pe-category-picker legend { margin-bottom: .7rem; color: #756b5e; font: 700 .72rem/1 "IBM Plex Sans", sans-serif; letter-spacing: .12em; text-transform: uppercase; }
.pe-category-option { display: flex; align-items: center; gap: .65rem; color: #25221e; font: 500 .88rem/1.35 "IBM Plex Sans", sans-serif; }
.pe-category-option--child { padding-left: 1.45rem; color: #665e54; }
.pe-category-option input { accent-color: #d9480f; }
.pe-category-empty { margin: 0; color: #8b8175; font-size: .82rem; }
</style>
