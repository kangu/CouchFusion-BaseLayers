<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: boolean): void }>();
</script>

<template>
  <label class="product-field product-field--toggle">
    <input
      type="checkbox"
      :checked="modelValue === true"
      :disabled="disabled"
      @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    />
    <span>{{ definition.label }}</span>
  </label>
</template>
