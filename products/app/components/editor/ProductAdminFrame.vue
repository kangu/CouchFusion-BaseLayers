<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; description: string }>();
</script>

<template>
  <div class="pa-frame">
    <header class="pa-frame__header">
      <div><p>{{ eyebrow }}</p><h1>{{ title }}</h1><span>{{ description }}</span></div>
      <div class="pa-frame__actions"><slot name="actions" /></div>
    </header>
    <main><slot /></main>
  </div>
</template>

<style scoped>
.pa-frame{--ink:#211d19;--proof:#d9480f;max-width:92rem;margin:0 auto;padding:1.5rem;color:var(--ink);font-family:"IBM Plex Sans","Helvetica Neue",sans-serif}.pa-frame__header{display:flex;justify-content:space-between;gap:2rem;align-items:end;border-bottom:2px solid var(--ink);padding:1.25rem 0 1.5rem}.pa-frame__header p{margin:0;color:var(--proof);font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase}.pa-frame__header h1{margin:.3rem 0;font:500 clamp(2rem,5vw,4rem)/.95 Georgia,serif;letter-spacing:-.045em}.pa-frame__header span{display:block;max-width:46rem;color:#7b7064;font-size:.86rem;line-height:1.5}.pa-frame__actions{display:flex;gap:.6rem}.pa-frame__actions :deep(a),.pa-frame__actions :deep(button){border:1px solid var(--ink);background:var(--ink);color:#fffaf1;padding:.7rem .9rem;font-size:.68rem;font-weight:800;letter-spacing:.09em;text-decoration:none;text-transform:uppercase;cursor:pointer}.pa-frame main{padding-top:1.25rem}@media(max-width:760px){.pa-frame{padding:1rem}.pa-frame__header{align-items:start;flex-direction:column}.pa-frame__actions{width:100%;flex-wrap:wrap}}
</style>
