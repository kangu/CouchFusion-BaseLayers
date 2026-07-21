<script setup lang="ts">
/**
 * Default admin home route for consumers that do not provide their own `/admin` page.
 */
definePageMeta({
  layout: 'admin-workspace',
  middleware: ['auth', 'role-auth'],
  authAllowedRoles: ['admin'],
})

useHead({
  title: 'Admin dashboard',
})
</script>

<template>
  <section class="flex flex-1 flex-col gap-6">
    <div>
      <p class="text-sm font-semibold uppercase tracking-[0.18em] text-slate-500">
        Workspace
      </p>
      <h1 class="mt-2 text-3xl font-semibold text-slate-950">
        Admin dashboard
      </h1>
      <p class="mt-3 max-w-2xl text-base leading-7 text-slate-600">
        Choose a workspace section from the sidebar to manage the available tools.
      </p>
    </div>
  </section>
</template>
