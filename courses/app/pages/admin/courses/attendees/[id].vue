<script setup lang="ts">
import { definePageMeta, useRoute } from '#imports';
import CoursesAttendees from '../../../../components/courses/CoursesAttendees.vue';
definePageMeta({layout:'admin-workspace',middleware:['auth','role-auth'],authAllowedRoles:['admin']});
const route=useRoute();
</script>
<template><CoursesAttendees :key="String(route.params.id)" :id="String(route.params.id)" /></template>
