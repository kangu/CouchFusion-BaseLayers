<script setup lang="ts">
definePageMeta({
  middleware: ['admin-auth'],
  layout: 'admin-workspace',
})

await navigateTo('/admin/products', { replace: true })
</script>

<template>
  <p>Redirecting to the products workspace…</p>
</template>
