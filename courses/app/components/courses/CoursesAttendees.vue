<script setup lang="ts">
import { useRoute } from '#imports';
import CoursesAttendeeDirectory from './CoursesAttendeeDirectory.vue';
defineProps<{id:string}>();
const route=useRoute();
</script>
<template><CoursesAttendeeDirectory :course-id="id" :offering-id="String(route.query.offeringId||'')" /></template>
