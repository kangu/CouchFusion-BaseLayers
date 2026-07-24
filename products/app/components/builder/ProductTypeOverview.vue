<script setup lang="ts">
import { computed } from "vue";
import type { ProductTypeDocument } from "../../types/schema";
import { flattenProductTypeFields } from "../../utils/product-type-fields";

const props = defineProps<{
  selectedType: ProductTypeDocument | null;
  savedTypes: ProductTypeDocument[];
}>();

const emit = defineEmits<{
  (event: "select", id: string): void;
  (event: "edit", id: string): void;
}>();

const summary = computed(() => ({
  sections: props.selectedType?.form.sections.length ?? 0,
  fields: props.selectedType
    ? flattenProductTypeFields(props.selectedType.form).length
    : 0,
}));
</script>

<template>
  <div class="type-overview pa-grid">
    <aside class="type-list-panel pa-card">
      <p class="panel-label">Saved types</p>
      <div class="saved-type-list pa-list" data-testid="saved-type-list">
        <button
          v-for="type in savedTypes"
          :key="type.id"
          class="pa-list-item"
          data-testid="saved-type-item"
          type="button"
          :aria-current="selectedType?.id === type.id ? 'true' : undefined"
          @click="emit('select', type.id)"
        >
          <strong>{{ type.name }}</strong>
          <span>{{ type.commerceMode }}</span>
        </button>
        <p v-if="!savedTypes.length" class="empty-copy">
          No saved types yet.
        </p>
      </div>
      <p class="list-help">
        Choose a type to inspect its current product-form contract.
      </p>
    </aside>

    <section
      v-if="selectedType"
      class="type-summary pa-card"
      data-testid="type-summary"
    >
      <header class="summary-heading">
        <div>
          <p class="summary-kicker">Current type contract</p>
          <h2>{{ selectedType.name }}</h2>
          <p class="summary-slug">/{{ selectedType.slug }}</p>
        </div>
        <span class="mode-stamp">{{ selectedType.commerceMode }}</span>
      </header>

      <dl class="summary-metrics pa-metrics">
        <div data-testid="summary-sections">
          <dt>Sections</dt>
          <dd>{{ summary.sections }}</dd>
        </div>
        <div data-testid="summary-fields">
          <dt>Fields</dt>
          <dd>{{ summary.fields }}</dd>
        </div>
      </dl>

      <div class="summary-facts">
        <div>
          <span>Name</span>
          <strong>{{ selectedType.name }}</strong>
        </div>
        <div>
          <span>Slug</span>
          <strong>{{ selectedType.slug }}</strong>
        </div>
        <div>
          <span>Commerce mode</span>
          <strong>{{ selectedType.commerceMode }}</strong>
        </div>
      </div>

      <div class="summary-actions">
        <p>
          Open the dedicated editor to change this Product Type.
        </p>
        <button
          class="pa-button pa-button--primary"
          data-testid="edit-type"
          type="button"
          @click="emit('edit', selectedType.id)"
        >
          Edit type
        </button>
      </div>
    </section>

    <div v-else class="editor-empty pa-empty">
      <strong>No type selected</strong>
      <span>Create a new product type to begin.</span>
    </div>
  </div>
</template>

<style scoped>
.type-overview {
  display: grid;
  grid-template-columns: 19rem minmax(0, 1fr);
  gap: 1.5rem;
}

.type-list-panel {
  align-self: start;
  padding: 1.1rem;
}

.panel-label,
.summary-kicker {
  margin: 0 0 0.8rem;
  color: var(--pa-accent);
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.saved-type-list {
  display: grid;
  gap: 0.35rem;
}

.saved-type-list button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  border: 1px solid transparent;
  border-radius: var(--pa-radius-sm);
  background: transparent;
  padding: 0.8rem;
  color: var(--pa-text);
  text-align: left;
  cursor: pointer;
}

.saved-type-list button strong {
  overflow: hidden;
  font-size: 0.875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.saved-type-list button span {
  color: var(--pa-text-muted);
  font-size: 0.65rem;
  font-weight: 750;
  text-transform: uppercase;
}

.saved-type-list button[aria-current="true"] {
  border-color: var(--pa-border);
  background: var(--pa-accent-soft);
}

.list-help,
.empty-copy,
.summary-actions p {
  margin: 1rem 0 0;
  color: var(--pa-text-muted);
  font-size: 0.8rem;
  line-height: 1.5;
}

.type-summary {
  display: grid;
  gap: 1.5rem;
  min-width: 0;
  padding: clamp(1.25rem, 3vw, 2rem);
}

.summary-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.summary-heading h2 {
  margin: 0;
  color: var(--pa-text);
  font-size: clamp(1.5rem, 3vw, 2.1rem);
  letter-spacing: -0.03em;
}

.summary-slug {
  margin: 0.4rem 0 0;
  color: var(--pa-text-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
}

.mode-stamp {
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  background: var(--pa-accent-soft);
  color: var(--pa-accent-hover);
  font-size: 0.7rem;
  font-weight: 750;
  text-transform: uppercase;
}

.summary-metrics {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.summary-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}

.summary-facts div {
  display: grid;
  gap: 0.3rem;
}

.summary-facts span {
  color: var(--pa-text-muted);
  font-size: 0.75rem;
}

.summary-facts strong {
  overflow-wrap: anywhere;
  color: var(--pa-text);
  font-size: 0.9rem;
}

.summary-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.summary-actions p {
  margin: 0;
}

@media (max-width: 800px) {
  .type-overview {
    grid-template-columns: minmax(0, 1fr);
  }

  .summary-facts {
    grid-template-columns: minmax(0, 1fr);
  }

  .summary-actions {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
