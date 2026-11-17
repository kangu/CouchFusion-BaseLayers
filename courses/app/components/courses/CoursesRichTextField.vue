<script setup lang="ts">
import ContentRichTextField from '../../../../content/app/components/admin/ContentRichTextField.vue';
import { coursesRichTextHtml } from '../../../utils/rich-text';
defineProps<{ modelValue?: string; label: string; disabled?: boolean; invalid?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
</script>
<template>
  <div class="courses-rich-field" :aria-invalid="invalid || undefined">
    <p class="courses-rich-label">{{ label }}</p>
    <ContentRichTextField :model-value="coursesRichTextHtml(modelValue)" :aria-label="label" :disabled="disabled" :debounce-ms="0" @update:model-value="emit('update:modelValue', $event)" />
  </div>
</template>
<style scoped>
.courses-rich-field { margin-block-end: 1rem; min-inline-size: 0; }
.courses-rich-label { font-size: .875rem; font-weight: 500; margin-block-end: .5rem; }
.courses-rich-field :deep(.rich-text-field__surface) { border-color: var(--aw-line-strong, #c7d1c7); }
.courses-rich-field :deep(.rich-text-field__button.is-active) { background: var(--aw-accent, #255b45); color: white; }
.courses-rich-field :deep(.rich-text-field__button) { min-height: 36px; padding: 6px 10px; font-size: .8125rem; }
.courses-rich-field[aria-invalid=true] :deep(.rich-text-field__frame) { border-color: #b42318; }
</style>
