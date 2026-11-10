<script setup lang="ts">
// Frame for every products admin page: title row (WordPress style: "Products  [Add new]"),
// an optional notice, then the page. Holds the shared admin styles (unscoped, under .pa).
defineProps<{
  title: string;
  /**
   * The admin shell's header already shows this title and the tab bar holds the page's main
   * action (ledger theme), so the title row is hidden there; other shells still show it.
   */
  titleInShell?: boolean;
  notice?: { type: "success" | "error"; message: string } | null;
}>();
defineEmits<{ (event: "dismiss"): void }>();
</script>

<template>
  <section class="pa">
    <header class="pa-head" :class="{ 'pa-head--shell': titleInShell }">
      <h1 class="pa-title">{{ title }}</h1>
      <slot name="actions" />
    </header>
    <div v-if="notice" class="pa-notice" :class="`pa-notice--${notice.type}`" role="status">
      <span>{{ notice.message }}</span>
      <slot name="notice-actions" />
      <button type="button" class="pa-notice__close" aria-label="Dismiss this notice" @click="$emit('dismiss')">×</button>
    </div>
    <slot />
  </section>
</template>

<style>
.pa {
  --pa-ink: var(--aw-ink, #0f1319);
  --pa-muted: var(--aw-muted, #67707d);
  --pa-line: var(--aw-line, #e5e8ed);
  --pa-line-strong: var(--aw-line-strong, #d3d8df);
  --pa-surface: var(--aw-surface, #fff);
  --pa-sunken: var(--aw-sunken, #f6f7f9);
  --pa-accent: var(--aw-accent, #2447d6);
  --pa-accent-text: var(--aw-accent-text, #2447d6);
  --pa-accent-soft: var(--aw-accent-soft, #e7edff);
  --pa-bad: var(--aw-bad, #b42318);
  --pa-bad-soft: var(--aw-bad-soft, #fdecea);
  --pa-good: var(--aw-good, #067647);
  --pa-good-soft: var(--aw-good-soft, #e7f6ec);
  --pa-warn: var(--aw-warn, #b54708);
  --pa-radius: var(--aw-radius, 12px);
  --pa-radius-sm: var(--aw-radius-sm, 8px);
  display: grid;
  gap: 1.25rem;
  align-content: start;
  max-width: 82rem;
  padding: 2rem clamp(1rem, 3vw, 2.5rem) 3rem;
  color: var(--pa-ink);
  font-size: 0.875rem;
}

.pa-head { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
.pa-title {
  margin: 0;
  font-family: var(--aw-font-display, inherit);
  font-size: var(--aw-title-size, 1.625rem);
  font-weight: var(--aw-display-weight, 600);
  letter-spacing: var(--aw-display-tracking, -0.025em);
  line-height: 1.2;
}

.pa-notice {
  display: flex; gap: 0.75rem; align-items: center;
  padding: 0.7rem 0.9rem;
  border: 1px solid var(--pa-line);
  border-left: 4px solid var(--pa-good);
  border-radius: var(--pa-radius-sm);
  background: var(--pa-surface);
}
.pa-notice--error { border-left-color: var(--pa-bad); background: var(--pa-bad-soft); }
.pa-notice > span { flex: 1; }
.pa-notice__close { border: 0; background: none; color: var(--pa-muted); font-size: 1.1rem; cursor: pointer; }

/* Buttons and links */
.pa-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;
  padding: 0.4rem 0.8rem;
  border: 1px solid var(--pa-line-strong);
  border-radius: var(--pa-radius-sm);
  background: var(--pa-surface);
  color: inherit;
  font: inherit; font-size: 0.8125rem; font-weight: 500;
  text-decoration: none; white-space: nowrap;
  cursor: pointer;
}
.pa-btn:hover:not(:disabled) { border-color: var(--pa-accent); color: var(--pa-accent-text); }
.pa-btn--primary { border-color: var(--pa-accent); background: var(--pa-accent); color: #fff; }
.pa-btn--primary:hover:not(:disabled) { color: #fff; filter: brightness(1.08); }
.pa-btn:disabled { opacity: 0.55; cursor: default; }
.pa-link {
  padding: 0; border: 0; background: none;
  color: var(--pa-accent-text); font: inherit; font-size: 0.8125rem;
  text-decoration: none; cursor: pointer;
}
.pa-link:hover { text-decoration: underline; }
.pa-link--danger { color: var(--pa-bad); }
.pa-link:disabled { opacity: 0.55; cursor: default; text-decoration: none; }

/* Boxes (WordPress "postbox") */
.pa-box { border: 1px solid var(--pa-line); border-radius: var(--pa-radius); background: var(--pa-surface); min-width: 0; }
.pa-box__head {
  display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: center;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--pa-line);
}
.pa-box__title { margin: 0; font-size: var(--aw-heading-size, 0.90625rem); font-weight: 600; }
.pa-box__body { display: grid; gap: 0.9rem; padding: 1rem; }

/* Form fields */
.pa-field { display: grid; gap: 0.35rem; min-width: 0; }
.pa-field > span:first-child, .pa-label { font-size: 0.8125rem; font-weight: 600; }
.pa-hint { margin: 0; color: var(--pa-muted); font-size: 0.78rem; line-height: 1.45; }
.pa-error { margin: 0; color: var(--pa-bad); font-size: 0.78rem; }
/* :where() keeps these at the specificity of one class, so page styles can override them. */
.pa :where(input:not([type="checkbox"], [type="radio"], [type="file"]), select, textarea) {
  width: 100%;
  min-width: 0;
  padding: 0.45rem 0.6rem;
  border: 1px solid var(--pa-line-strong);
  border-radius: var(--pa-radius-sm);
  background: var(--pa-surface);
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
}
.pa :where(textarea) { min-height: 6rem; resize: vertical; line-height: 1.5; }
.pa :where(input, select, textarea):focus-visible {
  outline: 2px solid var(--pa-accent-soft);
  border-color: var(--pa-accent);
}
.pa .pa-invalid { border-color: var(--pa-bad); }
.pa-check { display: inline-flex; gap: 0.45rem; align-items: center; font-size: 0.8125rem; cursor: pointer; }
.pa-check input { width: 1rem; height: 1rem; accent-color: var(--pa-accent); }
.pa-row { display: grid; gap: 0.9rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); }

/* Tables */
.pa-table-wrap { overflow-x: auto; border: 1px solid var(--pa-line); border-radius: var(--pa-radius); background: var(--pa-surface); }
.pa-table { width: 100%; border-collapse: collapse; }
.pa-table th {
  padding: 0.6rem 0.9rem;
  color: var(--pa-muted);
  font-family: var(--aw-font-label, ui-monospace, monospace);
  font-size: 0.6875rem; font-weight: 500;
  letter-spacing: 0.06em; text-align: left; text-transform: uppercase; white-space: nowrap;
}
.pa-table td { padding: 0.7rem 0.9rem; border-top: 1px solid var(--pa-line); line-height: 1.4; vertical-align: top; }
.pa-table tbody tr:hover { background: var(--pa-sunken); }
.pa-table .pa-empty { padding: 2.5rem 1rem; color: var(--pa-muted); text-align: center; }
.pa-muted { color: var(--pa-muted); }
.pa-thumb {
  display: block; width: 2.75rem; height: 2.75rem;
  border: 1px solid var(--pa-line); border-radius: 6px;
  background: var(--pa-sunken) center / cover no-repeat;
}
.pa-badge { display: inline-block; padding: 0.1rem 0.5rem; border-radius: 999px; font-size: 0.75rem; font-weight: 500; white-space: nowrap; }
.pa-badge--instock { background: var(--pa-good-soft); color: var(--pa-good); }
.pa-badge--outofstock { background: var(--pa-bad-soft); color: var(--pa-bad); }
.pa-badge--published { background: var(--pa-accent-soft); color: var(--pa-accent-text); }
.pa-badge--draft { background: #fef0c7; color: var(--pa-warn); }
.pa-badge--trash { background: var(--pa-sunken); color: var(--pa-muted); }
.pa-badge--onbackorder { background: #fef0c7; color: var(--pa-warn); }
/* Order statuses: one colour each (--tone / --tone-soft), shared by badges and status buttons. */
.pa-tone--pending { --tone: #5d6673; --tone-soft: #eef0f3; }
.pa-tone--processing { --tone: #067647; --tone-soft: #e3f4ea; }
.pa-tone--on-hold { --tone: #9a5b00; --tone-soft: #fdf0d5; }
.pa-tone--completed { --tone: #1f4fd1; --tone-soft: #e6edff; }
.pa-tone--cancelled { --tone: #b42318; --tone-soft: #fdecea; }
.pa-tone--refunded { --tone: #a3154f; --tone-soft: #fbe8ef; }
.pa-status { display: inline-flex; gap: 0.3rem; align-items: center; padding: 0.15rem 0.55rem; border-radius: 999px; background: var(--tone-soft, var(--pa-sunken)); color: var(--tone, var(--pa-muted)); font-size: 0.75rem; font-weight: 600; white-space: nowrap; }
.pa-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
