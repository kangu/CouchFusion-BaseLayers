<script setup lang="ts">
import { definePageMeta, useRoute } from "#imports";
import CoursesCourseEditor from "../../../components/courses/CoursesCourseEditor.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
const route = useRoute();
</script>
<template>
  <CoursesCourseEditor
    :key="String(route.params.id)"
    :id="String(route.params.id)"
  />
</template>
