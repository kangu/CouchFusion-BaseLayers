<script setup lang="ts">
defineProps<{ admin?: boolean; title?: string }>();
</script>
<template>
  <section class="courses-surface" :class="{ 'courses-admin': admin }">
    <header v-if="title">
      <p class="eyebrow">
        {{ admin ? "Administrare · Cursuri" : "Învățare și dialog" }}
      </p>
      <h1>{{ title }}</h1>
    </header>
    <nav v-if="admin" aria-label="Administrare cursuri">
      <a href="/admin/courses">Catalog</a
      ><a href="/admin/courses/new">Adaugă un curs</a
      ><a href="/admin/courses/instructors">Lectori</a
      ><a href="/admin/courses/offerings">Ediții și înscrieri</a>
    </nav>
    <slot />
  </section>
</template>
<style scoped>
.courses-surface {
  --cs-border: var(--aw-border, #dcded9);
  --cs-muted: var(--aw-text-muted, #626a64);
  color: var(--aw-text, #202b25);
  font: inherit;
  max-width: 1120px;
  margin: 0 auto;
  padding: clamp(20px, 4vw, 48px);
  line-height: 1.6;
}
.courses-surface :deep(*) {
  box-sizing: border-box;
}
.courses-surface header {
  margin-bottom: 2rem;
}
.eyebrow {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.15em;
  color: var(--cs-muted);
}
h1 {
  font-size: clamp(2rem, 4vw, 3.2rem);
  line-height: 1.15;
  font-weight: 500;
  letter-spacing: -0.035em;
  margin: 0.4rem 0 1rem;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 1.25rem;
  border-bottom: 1px solid var(--cs-border);
  padding: 0 0 1rem;
  margin-bottom: 2rem;
}
.courses-surface :deep(a) {
  color: inherit;
  text-underline-offset: 0.25em;
}
.courses-surface :deep(button) {
  font: inherit;
  cursor: pointer;
  border: 1px solid var(--cs-border);
  border-radius: 5px;
  background: var(--aw-surface, #f5f6f3);
  color: inherit;
  padding: 0.55rem 1rem;
  min-height: 44px;
}
.courses-surface :deep(button[type="submit"]) {
  background: var(--aw-accent, #244b3c);
  color: var(--aw-accent-contrast, #fff);
  border-color: transparent;
}
.courses-surface :deep(button:disabled) {
  opacity: 0.55;
  cursor: wait;
}
.courses-surface :deep(:focus-visible) {
  outline: 3px solid var(--aw-accent, #33785b);
  outline-offset: 3px;
}
.courses-surface :deep(label) {
  display: grid;
  gap: 0.3rem;
  font-size: 0.9rem;
  margin-bottom: 1rem;
}
.courses-surface :deep(input:not([type="checkbox"])),
.courses-surface :deep(textarea),
.courses-surface :deep(select) {
  width: 100%;
  font: inherit;
  color: inherit;
  background: var(--aw-surface, #fff);
  border: 1px solid var(--cs-border);
  border-radius: 4px;
  padding: 0.6rem 0.75rem;
  min-height: 44px;
}
.courses-surface :deep(textarea) {
  min-height: 110px;
  resize: vertical;
}
.courses-surface :deep(fieldset) {
  border: 1px solid var(--cs-border);
  padding: 1.25rem;
  margin: 1.5rem 0;
  min-width: 0;
}
.courses-surface :deep(legend) {
  padding: 0 0.5rem;
  font-weight: 600;
}
.courses-surface :deep(.grid) {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 270px), 1fr));
  gap: 1.5rem;
}
.courses-surface :deep(.card) {
  border: 1px solid var(--cs-border);
  padding: 1.5rem;
  border-radius: 6px;
  background: var(--aw-surface, #fff);
}
.courses-surface :deep(.card img) {
  width: 100%;
  aspect-ratio: 16/10;
  object-fit: cover;
}
.courses-surface :deep(.muted) {
  color: var(--cs-muted);
}
.courses-surface :deep(.actions) {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  align-items: center;
  margin: 1rem 0;
}
.courses-surface :deep(.prose) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: 75ch;
}
.courses-surface :deep([role="alert"]) {
  border-left: 3px solid #a13628;
  background: #fff1ed;
  color: #76291e;
  padding: 1rem;
  margin: 1rem 0;
}
.courses-surface :deep([aria-invalid="true"]) {
  border-color: #a13628;
}
.courses-surface :deep(table) {
  width: 100%;
  border-collapse: collapse;
}
.courses-surface :deep(th),
.courses-surface :deep(td) {
  text-align: left;
  border-bottom: 1px solid var(--cs-border);
  padding: 0.8rem;
}
.courses-surface :deep(.table-scroll) {
  overflow: auto;
}
.courses-surface :deep(.check) {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
}
.courses-surface :deep(.check input) {
  margin-top: 0.4rem;
}
.courses-admin h1 {
  font-size: 2rem;
}
</style>
