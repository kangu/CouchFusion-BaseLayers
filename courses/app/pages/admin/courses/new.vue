<script setup lang="ts">
import { definePageMeta } from "#imports";
import CoursesCourseEditor from "../../../components/courses/CoursesCourseEditor.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
</script>
<template><CoursesCourseEditor /></template>
