<script setup lang="ts">
// Product tags, entered like in WordPress: type, press Enter or comma, remove with ×.
import { ref } from "vue";

const model = defineModel<string[]>({ default: () => [] });
const draft = ref("");

const add = () => {
  const next = draft.value.split(",").map((tag) => tag.trim()).filter(Boolean);
  if (next.length) model.value = [...new Set([...model.value, ...next])];
  draft.value = "";
};

const onKey = (event: KeyboardEvent) => {
  if (event.key !== "," && event.key !== "Enter") return;
  event.preventDefault();
  add();
};
</script>

<template>
  <div class="pti">
    <div class="pti__add">
      <input v-model="draft" type="text" aria-label="Add new tag" placeholder="Add new tag" @keydown="onKey" />
      <button type="button" class="pa-btn" @click="add">Add</button>
    </div>
    <p class="pa-hint">Separate tags with commas.</p>
    <ul v-if="model.length" class="pti__list">
      <li v-for="tag in model" :key="tag">
        <button type="button" :aria-label="`Remove term: ${tag}`" @click="model = model.filter((item) => item !== tag)">×</button>
        {{ tag }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.pti { display: grid; gap: 0.45rem; }
.pti__add { display: flex; gap: 0.4rem; }
.pti__list { display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
.pti__list li { display: inline-flex; gap: 0.3rem; align-items: center; padding: 0.15rem 0.55rem 0.15rem 0.35rem; border-radius: 999px; background: var(--pa-accent-soft); color: var(--pa-accent-text); font-size: 0.78rem; }
.pti__list button { width: 1.1rem; height: 1.1rem; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; line-height: 1; cursor: pointer; }
.pti__list button:hover { background: var(--pa-surface); }
</style>
