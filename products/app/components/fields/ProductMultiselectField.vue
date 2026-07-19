<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: Array<string | number>): void;
}>();

const updateValue = (
  event: Event,
  definition: ProductFieldDefinitionDocument,
) => {
  const selected = Array.from(
    (event.target as HTMLSelectElement).selectedOptions,
  ).map((option) => option.value);
  const values = definition.options
    .filter((option) => selected.includes(String(option.value)))
    .map((option) => option.value);
  emit("update:modelValue", values);
};
</script>

<template>
  <label class="product-field">
    <span>{{ definition.label }}</span>
    <select
      multiple
      :value="Array.isArray(modelValue) ? modelValue.map(String) : []"
      :disabled="disabled"
      @change="updateValue($event, definition)"
    >
      <option
        v-for="option in definition.options"
        :key="String(option.value)"
        :value="String(option.value)"
      >
        {{ option.label }}
      </option>
    </select>
  </label>
</template>
