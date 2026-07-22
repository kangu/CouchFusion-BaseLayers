<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductFormLayout,
  ProductTypeDocument,
} from "../../types/schema";
import { slugifyProductTypeName } from "../../utils/product-type-editor";
import ProductFormBuilder from "./ProductFormBuilder.vue";

const props = withDefaults(
  defineProps<{
    modelValue: ProductTypeDocument | null;
    selectedType: ProductTypeDocument | null;
    savedTypes: ProductTypeDocument[];
    fields: ProductFieldDefinitionDocument[];
    fragments: ProductFormFragmentDocument[];
    saving?: boolean;
    deleting?: boolean;
    error?: string;
  }>(),
  { saving: false, deleting: false, error: "" },
);

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductTypeDocument): void;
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

const summary = computed(() => {
  const categories = props.selectedType?.resolvedLayout.categories ?? [];
  return {
    fragments: props.selectedType?.fragmentIds.length ?? 0,
    categories: categories.length,
    sections: categories.reduce(
      (total, category) => total + category.sections.length,
      0,
    ),
    fields: props.selectedType
      ? Object.keys(props.selectedType.definitions).length
      : 0,
  };
});

watch(identity, () => {
  slugCustomized.value = false;
});

const update = (patch: Partial<ProductTypeDocument>) => {
  if (!props.modelValue || props.saving || props.deleting) return;
  emit("update:modelValue", { ...props.modelValue, ...patch });
};

const updateName = (event: Event) => {
  const name = (event.target as HTMLInputElement).value;
  update({
    name,
    ...(!props.modelValue?._rev && !slugCustomized.value
      ? { slug: slugifyProductTypeName(name) }
      : {}),
  });
};

const updateSlug = (event: Event) => {
  slugCustomized.value = true;
  update({ slug: (event.target as HTMLInputElement).value });
};

const updateCommerceMode = (event: Event) =>
  update({
    commerceMode: (event.target as HTMLSelectElement).value as
      ProductTypeDocument["commerceMode"],
  });

const toggleFragment = (fragmentId: string, enabled: boolean) => {
  if (!props.modelValue) return;
  update({
    fragmentIds: enabled
      ? Array.from(new Set([...props.modelValue.fragmentIds, fragmentId]))
      : props.modelValue.fragmentIds.filter((id) => id !== fragmentId),
  });
};

const updateLayout = (localLayout: ProductFormLayout) =>
  update({ localLayout });
</script>

<template>
  <div class="type-workbench pa-grid">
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
          :disabled="Boolean(modelValue)"
          @click="emit('select', type.id)"
        >
          <strong>{{ type.name }}</strong>
          <span>{{ type.commerceMode }}</span>
        </button>
        <p v-if="!savedTypes.length" class="empty-copy">No saved types yet.</p>
      </div>
      <p v-if="modelValue" class="selection-lock">
        Save or cancel editing before choosing another type.
      </p>
      <p v-else class="list-help">
        Choose a type to inspect its current product-form contract.
      </p>
    </aside>

    <section v-if="modelValue" class="type-editing pa-stack" data-testid="type-editing">
      <div class="editing-details">
        <div class="editing-heading">
          <div>
            <p class="editor-state" data-testid="type-state">
              {{ modelValue._rev ? "Editing saved type" : "New unsaved type" }}
            </p>
            <h2>{{ modelValue.name || "Untitled type" }}</h2>
          </div>
          <span class="mode-stamp">{{ modelValue.commerceMode }}</span>
        </div>

        <div class="identity-fields">
          <label>
            Name
            <input
              data-testid="type-name"
              :value="modelValue.name"
              :disabled="saving || deleting"
              @input="updateName"
            >
          </label>
          <label>
            Slug
            <input
              data-testid="type-slug"
              :value="modelValue.slug"
              :disabled="saving || deleting"
              @input="updateSlug"
            >
          </label>
          <label>
            Commerce mode
            <select :value="modelValue.commerceMode" :disabled="saving || deleting" @change="updateCommerceMode">
              <option value="simple">Simple / one SKU</option>
              <option value="variant">Product with SKUs</option>
            </select>
          </label>
        </div>

        <fieldset class="fragment-fieldset">
          <legend>Reusable fragments</legend>
          <p v-if="!fragments.length" class="muted">No reusable fragments yet.</p>
          <label
            v-for="fragment in fragments"
            :key="fragment.id"
            class="fragment-choice"
          >
            <input
              type="checkbox"
              :disabled="saving || deleting"
              :checked="modelValue.fragmentIds.includes(fragment.id)"
              @change="toggleFragment(fragment.id, ($event.target as HTMLInputElement).checked)"
            >
            {{ fragment.name }}
          </label>
        </fieldset>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>

        <div class="form-actions">
          <button
            data-testid="save-type"
            type="button"
            :disabled="saving || deleting"
            @click="emit('save')"
          >
            {{ saving
              ? (modelValue._rev ? "Saving…" : "Adding…")
              : (modelValue._rev ? "Save type" : "Add type") }}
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
            data-testid="delete-type"
            type="button"
            class="danger"
            :disabled="saving || deleting"
            @click="emit('delete')"
          >
            {{ deleting ? "Deleting…" : "Delete type" }}
          </button>
        </div>
      </div>

      <ProductFormBuilder
        :model-value="modelValue.localLayout"
        :definitions="fields"
        :fragments="fragments"
        :readonly="saving || deleting"
        @update:model-value="updateLayout"
      />
    </section>

    <section
      v-else-if="selectedType"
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

      <dl class="summary-metrics">
        <div data-testid="summary-fragments">
          <dt>Fragments</dt>
          <dd>{{ summary.fragments }}</dd>
        </div>
        <div data-testid="summary-categories">
          <dt>Categories</dt>
          <dd>{{ summary.categories }}</dd>
        </div>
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
        <p>Editing creates an isolated working copy. This overview stays read-only.</p>
        <button class="pa-button pa-button--primary" data-testid="edit-type" type="button" @click="emit('edit')">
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
.type-workbench {
  display: grid;
  grid-template-columns: 19rem minmax(0, 1fr);
  gap: 1.5rem;
}

.type-list-panel {
  align-self: start;
  border-top: 3px solid #28231e;
  background: var(--pa-surface);
  padding: 1.1rem;
}

.panel-label,
.summary-kicker {
  margin: 0 0 0.8rem;
  color: #d9480f;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.11em;
  text-transform: uppercase;
}

.saved-type-list {
  display: grid;
  border-top: 1px solid #b9ac9c;
}

.saved-type-list button {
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
  color: #28231e;
  text-align: left;
  cursor: pointer;
}

.saved-type-list button strong {
  overflow: hidden;
  font-size: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.saved-type-list button span {
  color: #7e7367;
  font-size: 0.6rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.saved-type-list button[aria-current="true"] {
  border-left-color: #d9480f;
  background: var(--pa-accent-soft);
}

.saved-type-list button:focus-visible {
  outline: 2px solid #1473e6;
  outline-offset: 2px;
}

.saved-type-list button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.list-help,
.selection-lock,
.empty-copy,
.muted {
  margin: 1rem 0 0;
  color: #7e7367;
  font-size: 0.75rem;
  line-height: 1.5;
}

.selection-lock {
  border-left: 2px solid #d9480f;
  padding-left: 0.65rem;
  color: #9d2f0c;
}

.type-summary,
.type-editing,
.editor-empty {
  min-width: 0;
  border: 1px solid #cbbdab;
  background: #f2ece2;
}

.type-summary {
  padding: clamp(1.4rem, 3vw, 2.5rem);
}

.summary-heading,
.editing-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid var(--pa-border);
  padding-bottom: 1.25rem;
}

.summary-heading h2,
.editing-heading h2 {
  margin: 0;
  color: #211d19;
  font: inherit;
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 750;
}

.summary-slug {
  margin: 0.7rem 0 0;
  color: #7e7367;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
}

.mode-stamp {
  border: 1px solid #28231e;
  padding: 0.45rem 0.6rem;
  color: #28231e;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 1.5rem 0;
  border-block: 1px solid #cbbdab;
}

.summary-metrics div {
  border-right: 1px solid #cbbdab;
  padding: 1.1rem;
}

.summary-metrics div:last-child {
  border-right: 0;
}

.summary-metrics dt,
.summary-facts span {
  color: #7e7367;
  font-size: 0.6rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.summary-metrics dd {
  margin: 0.35rem 0 0;
  color: #d9480f;
  font: inherit;
  font-size: 1.5rem;
  font-weight: 750;
}

.summary-facts {
  display: grid;
  gap: 0;
}

.summary-facts div {
  display: grid;
  grid-template-columns: 10rem minmax(0, 1fr);
  gap: 1rem;
  border-bottom: 1px solid #d3c7b8;
  padding: 0.85rem 0;
}

.summary-facts strong {
  overflow-wrap: anywhere;
  color: #28231e;
  font-size: 0.82rem;
}

.summary-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 1.5rem;
}

.summary-actions p {
  max-width: 34rem;
  margin: 0;
  color: #7e7367;
  font-size: 0.75rem;
  line-height: 1.5;
}

.summary-actions button,
.form-actions button {
  border: 1px solid #28231e;
  background: #28231e;
  color: #fffaf1;
  padding: 0.75rem 1rem;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  cursor: pointer;
}

.type-editing {
  display: grid;
  gap: 1.25rem;
  border: 0;
  background: transparent;
}

.editing-details {
  border-top: 3px solid #28231e;
  background: var(--pa-surface);
  padding: 1.2rem;
}

.editor-state {
  margin: 0 0 0.55rem;
  color: #d9480f;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.identity-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1.2rem;
}

.identity-fields label,
.fragment-choice {
  display: grid;
  gap: 0.5rem;
  color: #28231e;
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.identity-fields input,
.identity-fields select {
  min-width: 0;
  border: 0;
  border-bottom: 1px solid #302a24;
  background: transparent;
  padding: 0.65rem 0;
  color: #28231e;
}

.fragment-fieldset {
  display: grid;
  gap: 0.55rem;
  margin-top: 1rem;
  border: 1px solid #c9beaf;
  padding: 0.8rem;
}

.fragment-fieldset legend {
  padding: 0 0.35rem;
  font-size: 0.65rem;
  font-weight: 800;
  text-transform: uppercase;
}

.fragment-choice {
  display: flex;
  align-items: center;
  text-transform: none;
}

.fragment-choice input {
  width: auto;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1rem;
  border-top: 1px solid var(--pa-border);
  padding-top: 1rem;
}

.form-actions .secondary {
  background: transparent;
  color: #28231e;
}

.form-actions .danger {
  margin-left: auto;
  background: transparent;
  color: #a52b12;
}

.form-actions button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.form-error {
  margin: 1rem 0 0;
  border: 1px solid #d9480f;
  background: #fff4ed;
  padding: 0.7rem;
  color: #9d2f0c;
  font-size: 0.75rem;
  line-height: 1.4;
}

.editor-empty {
  display: grid;
  place-content: center;
  gap: 0.5rem;
  min-height: 20rem;
  border-style: dashed;
  text-align: center;
}

.editor-empty strong {
  font: inherit;
  font-size: 1.25rem;
  font-weight: 750;
}

.editor-empty span {
  color: #83776a;
  font-size: 0.8rem;
}

@media (max-width: 900px) {
  .type-workbench {
    grid-template-columns: 1fr;
  }

  .summary-metrics,
  .identity-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .summary-heading,
  .editing-heading,
  .summary-actions {
    align-items: stretch;
    flex-direction: column;
  }

  .summary-metrics,
  .identity-fields {
    grid-template-columns: 1fr;
  }

  .summary-metrics div {
    border-right: 0;
    border-bottom: 1px solid #cbbdab;
  }

  .summary-facts div {
    grid-template-columns: 1fr;
  }

  .form-actions .danger {
    margin-left: 0;
  }
}
</style>
