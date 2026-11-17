<script setup lang="ts">
import { definePageMeta } from "#imports";
import CoursesOfferingEditor from "../../../../components/courses/CoursesOfferingEditor.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
</script>
<template><CoursesOfferingEditor /></template>
