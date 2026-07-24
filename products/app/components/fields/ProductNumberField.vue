<script setup lang="ts">
import type { ProductTypeField } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductTypeField;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: number | null): void }>();

const updateValue = (event: Event) => {
  const value = (event.target as HTMLInputElement).value;
  emit("update:modelValue", value === "" ? null : Number(value));
};
</script>

<template>
  <label class="product-field">
    <span>{{ definition.label }}</span>
    <input
      type="number"
      :value="typeof modelValue === 'number' ? modelValue : ''"
      :disabled="disabled"
      :required="definition.required"
      @input="updateValue"
    />
  </label>
</template>
