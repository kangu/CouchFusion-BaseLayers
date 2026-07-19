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
    <textarea
      :value="typeof modelValue === 'string' ? modelValue : ''"
      :disabled="disabled"
      :required="definition.required"
      rows="5"
      @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    />
    <small v-if="definition.helpText">{{ definition.helpText }}</small>
  </label>
</template>
