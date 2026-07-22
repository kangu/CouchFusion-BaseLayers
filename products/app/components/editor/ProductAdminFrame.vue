<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; description: string }>();
</script>

<template>
  <div class="pa-frame">
    <header class="pa-page-header">
      <div class="pa-page-header__copy">
        <p v-if="eyebrow" class="pa-page-context">{{ eyebrow }}</p>
        <h1 class="pa-page-title">{{ title }}</h1>
        <p class="pa-page-description">{{ description }}</p>
      </div>
      <div class="pa-page-actions"><slot name="actions" /></div>
    </header>
    <main class="pa-frame__content"><slot /></main>
  </div>
</template>

<style src="../../assets/css/products-admin.css"></style>

<style scoped>
.pa-frame__content {
  padding-top: 1.5rem;
}
</style>
