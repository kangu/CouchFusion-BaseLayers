<script setup lang="ts">
import { definePageMeta } from '#imports';
import CoursesAttendeeDirectory from '../../components/courses/CoursesAttendeeDirectory.vue';
definePageMeta({layout:'admin-workspace',middleware:['auth','role-auth'],authAllowedRoles:['admin']});
</script>
<template><CoursesAttendeeDirectory /></template>
