<script setup lang="ts">
import { computed } from "vue";
import type { ProductTypeField } from "../../types/schema";
import { resolveProductCoreFieldRenderer } from "../../composables/useProductRendererRegistry";
import { resolveProductTypeField } from "../../utils/product-type-fields";

const props = defineProps<{
  modelValue?: unknown;
  field: ProductTypeField;
  disabled?: boolean;
  issue?: string;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: unknown): void;
}>();

const renderer = computed(() =>
  resolveProductCoreFieldRenderer(props.field.fieldType),
);
const rendererDefinition = computed(() => resolveProductTypeField(props.field));
</script>

<template>
  <div class="pe-dynamic-field" :class="{ 'pe-dynamic-field--invalid': issue }">
    <component
      :is="renderer"
      :model-value="modelValue"
      :definition="rendererDefinition"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <p v-if="issue" class="pe-field-issue" role="alert">{{ issue }}</p>
  </div>
</template>

<style scoped>
.pe-dynamic-field { min-width: 0; }
.pe-dynamic-field--invalid { padding: 0.7rem; border: 1px solid #f3b8b3; border-radius: var(--pa-radius-sm); background: var(--pa-danger-soft); }
.pe-field-issue { margin: 0.4rem 0 0; color: var(--pa-danger); font-size: 0.75rem; font-weight: 650; line-height: 1.35; }
</style>
