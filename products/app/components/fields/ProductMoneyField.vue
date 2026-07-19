<script setup lang="ts">
import { computed } from "vue";
import type { ProductFieldDefinitionDocument } from "../../types/schema";

interface MoneyValue {
  amount: number;
  currency: string;
}

const props = defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: MoneyValue): void }>();

const value = computed<MoneyValue>(() => {
  if (
    typeof props.modelValue === "object" &&
    props.modelValue !== null &&
    "amount" in props.modelValue &&
    "currency" in props.modelValue
  ) {
    return props.modelValue as MoneyValue;
  }
  return { amount: 0, currency: "RON" };
});

const updateAmount = (event: Event) => {
  emit("update:modelValue", {
    ...value.value,
    amount: Number((event.target as HTMLInputElement).value),
  });
};

const updateCurrency = (event: Event) => {
  emit("update:modelValue", {
    ...value.value,
    currency: (event.target as HTMLInputElement).value.toUpperCase(),
  });
};
</script>

<template>
  <fieldset class="product-field product-field--money">
    <legend>{{ definition.label }}</legend>
    <input
      type="number"
      step="0.01"
      :value="value.amount"
      :disabled="disabled"
      @input="updateAmount"
    />
    <input
      type="text"
      maxlength="3"
      :value="value.currency"
      :disabled="disabled"
      aria-label="Currency"
      @input="updateCurrency"
    />
  </fieldset>
</template>
