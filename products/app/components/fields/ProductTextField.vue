<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: string): void }>();

const updateValue = (event: Event) => {
  emit("update:modelValue", (event.target as HTMLInputElement).value);
};
</script>

<template>
  <label class="product-field">
    <span>{{ definition.label }}</span>
    <input
      type="text"
      :value="typeof modelValue === 'string' ? modelValue : ''"
      :disabled="disabled"
      :required="definition.required"
      @input="updateValue"
    />
    <small v-if="definition.helpText">{{ definition.helpText }}</small>
  </label>
</template>
