<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: string): void }>();
</script>

<template>
  <label class="product-field">
    <span>{{ definition.label }}</span>
    <input
      type="text"
      autocomplete="off"
      :value="typeof modelValue === 'string' ? modelValue : ''"
      :disabled="disabled"
      :required="definition.required"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value.trimStart())"
    />
  </label>
</template>
