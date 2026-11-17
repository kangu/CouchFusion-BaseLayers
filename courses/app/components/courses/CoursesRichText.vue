<script setup lang="ts">
import { computed } from 'vue';
import { coursesRichTextHtml } from '../../../utils/rich-text';
const props = defineProps<{ value?: string }>();
const html = computed(() => coursesRichTextHtml(props.value));
</script>
<template><div class="courses-rich-text" v-html="html" /></template>
<style scoped>
.courses-rich-text { overflow-wrap: anywhere; line-height: 1.65; }
.courses-rich-text :deep(p) { margin-block: 0 .75em; }
.courses-rich-text :deep(ul), .courses-rich-text :deep(ol) { padding-inline-start: 1.5em; margin-block: .75em; }
.courses-rich-text :deep(ul) { list-style: disc; }
.courses-rich-text :deep(ol) { list-style: decimal; }
.courses-rich-text :deep(h1), .courses-rich-text :deep(h2), .courses-rich-text :deep(h3) { font-weight: 600; line-height: 1.25; margin-block: 1em .5em; }
.courses-rich-text :deep(h1) { font-size: 1.6em; }
.courses-rich-text :deep(h2) { font-size: 1.35em; }
.courses-rich-text :deep(h3) { font-size: 1.15em; }
.courses-rich-text :deep(blockquote) { border-inline-start: 3px solid var(--aw-line-strong, #c7d1c7); padding-inline-start: 1em; }
.courses-rich-text :deep(a) { text-decoration: underline; text-underline-offset: .2em; }
.courses-rich-text :deep(pre) { white-space: pre-wrap; background: var(--aw-sunken, #f5f6f3); padding: 1em; }
</style>
