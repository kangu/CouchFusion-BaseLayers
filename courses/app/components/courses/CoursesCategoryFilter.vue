<script setup lang="ts">
import CoursesMultiSelectFilter from './CoursesMultiSelectFilter.vue';
defineProps<{ modelValue: string[]; options: string[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
</script>
<template><CoursesMultiSelectFilter :model-value="modelValue" :options="options" name="categories" label="Categorii" placeholder="Toate categoriile" @update:model-value="emit('update:modelValue', $event)" /></template>
