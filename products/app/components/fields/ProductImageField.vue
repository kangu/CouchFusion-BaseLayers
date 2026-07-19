<script setup lang="ts">
import { computed } from "vue";
import type { ProductFieldDefinitionDocument } from "../../types/schema";

interface ImageValue {
  url: string;
  transforms?: string[];
}

const props = defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionDocument;
  disabled?: boolean;
}>();

const emit = defineEmits<{ (event: "update:modelValue", value: ImageValue): void }>();

const value = computed<ImageValue>(() => {
  if (
    typeof props.modelValue === "object" &&
    props.modelValue !== null &&
    "url" in props.modelValue
  ) {
    return props.modelValue as ImageValue;
  }
  return { url: "", transforms: [] };
});

const updateUrl = (event: Event) => {
  emit("update:modelValue", {
    ...value.value,
    url: (event.target as HTMLInputElement).value,
  });
};

const updateTransforms = (event: Event) => {
  emit("update:modelValue", {
    ...value.value,
    transforms: (event.target as HTMLInputElement).value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  });
};
</script>

<template>
  <fieldset class="product-field product-field--image">
    <legend>{{ definition.label }}</legend>
    <input
      type="url"
      :value="value.url"
      :disabled="disabled"
      placeholder="https://…"
      @input="updateUrl"
    />
    <input
      type="text"
      :value="value.transforms?.join(', ')"
      :disabled="disabled"
      placeholder="w-800, q-80"
      aria-label="Image transforms"
      @input="updateTransforms"
    />
  </fieldset>
</template>
