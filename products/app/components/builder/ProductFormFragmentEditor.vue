<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductFormLayout,
  ProductTypeDocument,
} from "../../types/schema";
import { slugifyProductFormFragmentName } from "../../utils/product-form-fragment-editor";
import ProductFormBuilder from "./ProductFormBuilder.vue";

const props = withDefaults(
  defineProps<{
    modelValue: ProductFormFragmentDocument | null;
    selectedFragment: ProductFormFragmentDocument | null;
    savedFragments: ProductFormFragmentDocument[];
    fields: ProductFieldDefinitionDocument[];
    productTypes: ProductTypeDocument[];
    saving?: boolean;
    deleting?: boolean;
    error?: string;
  }>(),
  { saving: false, deleting: false, error: "" },
);

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductFormFragmentDocument): void;
  (event: "select", id: string): void;
  (event: "edit"): void;
  (event: "cancel"): void;
  (event: "save"): void;
  (event: "delete"): void;
}>();

const slugCustomized = ref(false);
const identity = computed(
  () => `${props.modelValue?.id ?? "none"}:${props.modelValue?._rev ?? "new"}`,
);
const mutationActive = computed(() => props.saving || props.deleting);

const summary = computed(() => {
  const categories = props.selectedFragment?.layout.categories ?? [];
  const sections = categories.flatMap((category) => category.sections);
  return {
    categories: categories.length,
    sections: sections.length,
    fields: sections.reduce(
      (total, section) => total + section.placements.length,
      0,
    ),
  };
});

const referencingTypes = computed(() =>
  props.selectedFragment
    ? props.productTypes.filter((type) =>
        type.fragmentIds.includes(props.selectedFragment!.id),
      )
    : [],
);

watch(identity, () => {
  slugCustomized.value = false;
});

const update = (patch: Partial<ProductFormFragmentDocument>) => {
  if (!props.modelValue) return;
  emit("update:modelValue", { ...props.modelValue, ...patch });
};

const updateName = (event: Event) => {
  const name = (event.target as HTMLInputElement).value;
  update({
    name,
    ...(!props.modelValue?._rev && !slugCustomized.value
      ? { slug: slugifyProductFormFragmentName(name) }
      : {}),
  });
};

const updateSlug = (event: Event) => {
  slugCustomized.value = true;
  update({ slug: (event.target as HTMLInputElement).value });
};

const updateStatus = (event: Event) =>
  update({
    status: (event.target as HTMLSelectElement)
      .value as ProductFormFragmentDocument["status"],
  });

const updateLayout = (layout: ProductFormLayout) => update({ layout });
</script>

<template>
  <div class="fragment-workbench pa-grid">
    <aside class="fragment-list-panel pa-card">
      <p class="panel-label">Saved fragments</p>
      <div
        class="saved-fragment-list pa-list"
        data-testid="saved-fragment-list"
      >
        <button
          v-for="fragment in savedFragments"
          :key="fragment.id"
          class="pa-list-item"
          data-testid="saved-fragment-item"
          type="button"
          :aria-current="selectedFragment?.id === fragment.id ? 'true' : undefined"
          :disabled="Boolean(modelValue)"
          @click="emit('select', fragment.id)"
        >
          <strong>{{ fragment.name }}</strong>
          <span>{{ fragment.status }}</span>
        </button>
        <p v-if="!savedFragments.length" class="empty-copy">
          No saved fragments yet.
        </p>
      </div>
      <p v-if="modelValue" class="selection-lock">
        Save or cancel editing before choosing another fragment.
      </p>
      <p v-else class="list-help">
        Choose a fragment to inspect its reusable form structure.
      </p>
    </aside>

    <section
      v-if="modelValue"
      class="fragment-editing pa-stack"
      data-testid="fragment-editing"
    >
      <div class="editing-details">
        <header class="editing-heading">
          <div>
            <p class="editor-state">
              {{ modelValue._rev
                ? "Editing saved fragment"
                : "New unsaved fragment" }}
            </p>
            <h2>{{ modelValue.name || "Untitled fragment" }}</h2>
          </div>
          <span class="status-stamp">{{ modelValue.status }}</span>
        </header>

        <div class="identity-fields">
          <label>
            Name
            <input
              data-testid="fragment-name"
              :value="modelValue.name"
              :disabled="mutationActive"
              @input="updateName"
            >
          </label>
          <label>
            Slug
            <input
              data-testid="fragment-slug"
              :value="modelValue.slug"
              :disabled="mutationActive"
              @input="updateSlug"
            >
          </label>
          <label>
            Status
            <select
              :value="modelValue.status"
              :disabled="mutationActive"
              @change="updateStatus"
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        </div>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>

        <div class="form-actions">
          <button
            data-testid="save-fragment"
            type="button"
            :disabled="saving || deleting"
            @click="emit('save')"
          >
            {{ saving
              ? (modelValue._rev ? "Saving…" : "Adding…")
              : (modelValue._rev ? "Save fragment" : "Add fragment") }}
          </button>
          <button
            data-testid="cancel-editing"
            type="button"
            class="secondary"
            :disabled="saving || deleting"
            @click="emit('cancel')"
          >
            Cancel editing
          </button>
          <button
            v-if="modelValue._rev"
            data-testid="delete-fragment"
            type="button"
            class="danger"
            :disabled="saving || deleting"
            @click="emit('delete')"
          >
            {{ deleting ? "Deleting…" : "Delete fragment" }}
          </button>
        </div>
      </div>

      <ProductFormBuilder
        :model-value="modelValue.layout"
        :definitions="fields"
        :readonly="mutationActive"
        @update:model-value="updateLayout"
      />
    </section>

    <section
      v-else-if="selectedFragment"
      class="fragment-summary pa-card"
      data-testid="fragment-summary"
    >
      <header class="summary-heading">
        <div>
          <p class="summary-kicker">Reusable form structure</p>
          <h2>{{ selectedFragment.name }}</h2>
          <p class="summary-slug">/{{ selectedFragment.slug }}</p>
        </div>
        <span class="status-stamp">{{ selectedFragment.status }}</span>
      </header>

      <dl class="summary-metrics">
        <div data-testid="summary-categories">
          <dt>Categories</dt>
          <dd>{{ summary.categories }}</dd>
        </div>
        <div data-testid="summary-sections">
          <dt>Sections</dt>
          <dd>{{ summary.sections }}</dd>
        </div>
        <div data-testid="summary-fields">
          <dt>Field placements</dt>
          <dd>{{ summary.fields }}</dd>
        </div>
      </dl>

      <div class="summary-facts">
        <div>
          <span>Name</span>
          <strong>{{ selectedFragment.name }}</strong>
        </div>
        <div>
          <span>Slug</span>
          <strong>{{ selectedFragment.slug }}</strong>
        </div>
        <div>
          <span>Status</span>
          <strong>{{ selectedFragment.status }}</strong>
        </div>
      </div>

      <section
        class="reference-ledger"
        data-testid="summary-references"
      >
        <p class="summary-kicker">Referenced by product types</p>
        <ul v-if="referencingTypes.length">
          <li v-for="type in referencingTypes" :key="type.id">
            <strong>{{ type.name }}</strong>
            <span>{{ type.commerceMode }}</span>
          </li>
        </ul>
        <p v-else class="unreferenced">
          Not referenced by a product type. This fragment can be deleted safely.
        </p>
      </section>

      <div class="summary-actions">
        <p>
          Editing creates an isolated working copy. This overview stays read-only.
        </p>
        <button
          class="pa-button pa-button--primary"
          data-testid="edit-fragment"
          type="button"
          @click="emit('edit')"
        >
          Edit fragment
        </button>
      </div>
    </section>

    <div v-else class="editor-empty pa-empty">
      <strong>No fragment selected</strong>
      <span>Create a new reusable form fragment to begin.</span>
    </div>
  </div>
</template>

<style scoped>
.fragment-workbench {
  --ink: #28231e;
  --paper: var(--pa-surface);
  --paper-light: var(--pa-surface-muted);
  --muted: #7e7367;
  --proof: #d9480f;
  display: grid;
  grid-template-columns: 19rem minmax(0, 1fr);
  gap: 1.5rem;
  color: var(--ink);
}

.fragment-list-panel {
  align-self: start;
  border-top: 3px solid var(--ink);
  background: var(--paper);
  padding: 1.1rem;
}

.panel-label,
.summary-kicker,
.editor-state {
  margin: 0 0 0.8rem;
  color: var(--proof);
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}

.saved-fragment-list {
  display: grid;
  border-top: 1px solid #b9ac9c;
}

.saved-fragment-list button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  border: 0;
  border-bottom: 1px solid #b9ac9c;
  border-left: 3px solid transparent;
  background: transparent;
  padding: 0.85rem 0.7rem;
  color: var(--ink);
  text-align: left;
  cursor: pointer;
}

.saved-fragment-list button strong {
  overflow: hidden;
  font-size: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.saved-fragment-list button span,
.reference-ledger li span {
  color: var(--muted);
  font-size: 0.6rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.saved-fragment-list button[aria-current="true"] {
  border-left-color: var(--proof);
  background: var(--paper-light);
}

.saved-fragment-list button:focus-visible,
.form-actions button:focus-visible,
.summary-actions button:focus-visible {
  outline: 2px solid #1473e6;
  outline-offset: 2px;
}

.saved-fragment-list button:disabled {
  cursor: not-allowed;
  opacity: 0.48;
}

.empty-copy,
.list-help,
.selection-lock,
.unreferenced {
  color: var(--muted);
  font-size: 0.75rem;
  line-height: 1.5;
}

.selection-lock {
  color: var(--proof);
}

.fragment-editing,
.fragment-summary,
.editor-empty {
  min-width: 0;
  border-top: 3px solid var(--ink);
}

.editing-details,
.fragment-summary {
  background: var(--paper-light);
  padding: 1.5rem;
}

.editing-heading,
.summary-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 1.25rem;
  border-bottom: 1px solid #b9ac9c;
}

.editing-heading h2,
.summary-heading h2,
.editor-empty strong {
  margin: 0;
  font: inherit;
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 750;
  letter-spacing: -0.04em;
}

.summary-slug {
  margin: 0.55rem 0 0;
  color: var(--muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
}

.status-stamp {
  border: 1px solid var(--ink);
  padding: 0.4rem 0.55rem;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.identity-fields {
  display: grid;
  grid-template-columns: 1fr 1fr 0.65fr;
  gap: 1rem;
  margin-top: 1.25rem;
}

.identity-fields label {
  display: grid;
  gap: 0.45rem;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.identity-fields input,
.identity-fields select {
  min-width: 0;
  border: 0;
  border-bottom: 1px solid var(--ink);
  background: transparent;
  padding: 0.7rem 0.15rem;
  color: var(--ink);
  font: inherit;
  text-transform: none;
}

.form-actions,
.summary-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1.35rem;
}

.form-actions button,
.summary-actions button {
  border: 1px solid var(--ink);
  background: var(--ink);
  padding: 0.75rem 1rem;
  color: white;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
}

.form-actions .secondary {
  background: transparent;
  color: var(--ink);
}

.form-actions .danger {
  margin-left: auto;
  border-color: #a22b16;
  background: #a22b16;
}

.form-actions button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.form-error {
  border-left: 3px solid #a22b16;
  background: #f7dfd8;
  padding: 0.8rem;
  color: #7e2010;
  font-size: 0.75rem;
}

.fragment-editing :deep(.pfb-builder) {
  margin-top: 1.5rem;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 1.5rem 0;
  border-top: 1px solid #b9ac9c;
  border-bottom: 1px solid #b9ac9c;
}

.summary-metrics div {
  padding: 1rem;
  border-right: 1px solid #b9ac9c;
}

.summary-metrics div:last-child {
  border-right: 0;
}

.summary-metrics dt,
.summary-facts span {
  color: var(--muted);
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.summary-metrics dd {
  margin: 0.35rem 0 0;
  color: var(--proof);
  font: inherit;
  font-size: 1.5rem;
  font-weight: 750;
}

.summary-facts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}

.summary-facts div {
  display: grid;
  gap: 0.4rem;
}

.summary-facts strong {
  overflow-wrap: anywhere;
  font-size: 0.82rem;
}

.reference-ledger {
  margin-top: 1.6rem;
  border-top: 1px solid var(--pa-border);
  padding-top: 1rem;
}

.reference-ledger ul {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.reference-ledger li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid #b9ac9c;
  padding: 0.7rem 0;
  font-size: 0.78rem;
}

.summary-actions {
  justify-content: space-between;
  border-top: 1px solid #b9ac9c;
  padding-top: 1.2rem;
}

.summary-actions p {
  max-width: 34rem;
  margin: 0;
  color: var(--muted);
  font-size: 0.75rem;
  line-height: 1.5;
}

.editor-empty {
  display: grid;
  place-content: center;
  min-height: 28rem;
  border: 1px dashed #b9ac9c;
  border-top: 3px solid var(--ink);
  background: var(--paper);
  text-align: center;
}

.editor-empty span {
  margin-top: 0.75rem;
  color: var(--muted);
  font-size: 0.78rem;
}

@media (max-width: 900px) {
  .fragment-workbench {
    grid-template-columns: 1fr;
  }

  .identity-fields,
  .summary-facts {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .summary-metrics {
    grid-template-columns: 1fr;
  }

  .summary-metrics div {
    border-right: 0;
    border-bottom: 1px solid #b9ac9c;
  }

  .summary-metrics div:last-child {
    border-bottom: 0;
  }

  .editing-heading,
  .summary-heading,
  .summary-actions,
  .form-actions {
    align-items: stretch;
    flex-direction: column;
  }

  .form-actions .danger {
    margin-left: 0;
  }
}
</style>
