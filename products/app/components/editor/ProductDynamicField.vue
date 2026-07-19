<script setup lang="ts">
import { computed } from "vue";
import type { ProductFieldDefinitionSnapshot } from "../../types/schema";
import { resolveProductRenderer } from "../../composables/useProductRendererRegistry";

const props = defineProps<{
  modelValue?: unknown;
  definition: ProductFieldDefinitionSnapshot;
  disabled?: boolean;
  issue?: string;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: unknown): void;
}>();

const renderer = computed(() => resolveProductRenderer(props.definition.rendererId));
const rendererDefinition = computed(() => ({
  ...props.definition,
  _id: `product_field_definition:${props.definition.id}`,
}));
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
.pe-dynamic-field--invalid { border-left: 3px solid #d9480f; padding-left: .75rem; }
.pe-field-issue { margin: .4rem 0 0; color: #b93815; font: 600 .75rem/1.35 "IBM Plex Sans", sans-serif; }
</style>
