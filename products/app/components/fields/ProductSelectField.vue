<script setup lang="ts">
import type { ProductFieldDefinitionDocument } from "../../types/schema";

defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: string | number | undefined): void;
}>();

const updateValue = (
  event: Event,
  definition: ProductFieldDefinitionDocument,
) => {
  const rawValue = (event.target as HTMLSelectElement).value;
  const option = definition.options.find(
    (candidate) => String(candidate.value) === rawValue,
  );
  emit("update:modelValue", option?.value);
};
</script>

<template>
  <label class="product-field">
    <span>{{ definition.label }}</span>
    <select
      :value="modelValue === undefined ? '' : String(modelValue)"
      :disabled="disabled"
      :required="definition.required"
      @change="updateValue($event, definition)"
    >
      <option value="">Select</option>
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
