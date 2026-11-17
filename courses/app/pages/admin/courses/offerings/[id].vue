<script setup lang="ts">
import { definePageMeta, useRoute } from "#imports";
import CoursesOfferingEditor from "../../../../components/courses/CoursesOfferingEditor.vue";
definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});
const route = useRoute();
</script>
<template>
  <CoursesOfferingEditor
    :key="String(route.params.id)"
    :id="String(route.params.id)"
  />
</template>
