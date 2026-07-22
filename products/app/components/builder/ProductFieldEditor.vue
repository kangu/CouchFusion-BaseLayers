<script setup lang="ts">
import { computed } from "vue";
import type { ProductFieldDefinitionDocument } from "../../types/schema";
import { productRendererOptions } from "../../utils/product-field-editor";

const props = withDefaults(
  defineProps<{
    modelValue: ProductFieldDefinitionDocument | null;
    selectedField: ProductFieldDefinitionDocument | null;
    savedFields: ProductFieldDefinitionDocument[];
    rendererIds: string[];
    saving?: boolean;
    error?: string;
  }>(),
  { saving: false, error: "" },
);

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductFieldDefinitionDocument): void;
  (event: "select", id: string): void;
  (event: "edit"): void;
  (event: "cancel"): void;
  (event: "save"): void;
}>();

const rendererOptions = computed(() =>
  productRendererOptions(
    props.rendererIds,
    props.modelValue?.rendererId ?? props.selectedField?.rendererId,
  ),
);

const rendererAvailable = computed(() => {
  if (!props.modelValue) return true;
  return rendererOptions.value.some(
    (option) =>
      option.id === props.modelValue?.rendererId && option.available,
  );
});

const summaryRenderer = computed(() =>
  rendererOptions.value.find(
    (option) => option.id === props.selectedField?.rendererId,
  ),
);

const update = (patch: Partial<ProductFieldDefinitionDocument>) => {
  if (!props.modelValue || props.saving) return;
  emit("update:modelValue", { ...props.modelValue, ...patch });
};

const updateFromInput = (
  key: "label" | "key" | "description" | "helpText",
  event: Event,
) => update({ [key]: (event.target as HTMLInputElement).value });

const updateRenderer = (event: Event) =>
  update({ rendererId: (event.target as HTMLSelectElement).value });

const updateValueType = (event: Event) =>
  update({
    valueType: (event.target as HTMLSelectElement)
      .value as ProductFieldDefinitionDocument["valueType"],
  });

const updateCardinality = (event: Event) =>
  update({
    cardinality: (event.target as HTMLSelectElement)
      .value as ProductFieldDefinitionDocument["cardinality"],
  });

const updateScope = (event: Event) =>
  update({
    scope: (event.target as HTMLSelectElement)
      .value as ProductFieldDefinitionDocument["scope"],
  });

const updateStatus = (event: Event) =>
  update({
    status: (event.target as HTMLSelectElement)
      .value as ProductFieldDefinitionDocument["status"],
  });

const updateBoolean = (key: "required" | "public", event: Event) =>
  update({ [key]: (event.target as HTMLInputElement).checked });
</script>

<template>
  <div class="field-workbench pa-grid">
    <aside class="field-list-panel pa-card">
      <p class="panel-label">Saved fields</p>
      <div class="saved-field-list pa-list" data-testid="saved-field-list">
        <button
          v-for="field in savedFields"
          :key="field.id"
          class="pa-list-item"
          data-testid="saved-field-item"
          type="button"
          :aria-current="selectedField?.id === field.id ? 'true' : undefined"
          :disabled="Boolean(modelValue) || saving"
          @click="emit('select', field.id)"
        >
          <span class="field-item-heading">
            <strong>{{ field.label }}</strong>
            <code>{{ field.key }}</code>
          </span>
          <span class="field-item-meta">
            <span>{{ field.valueType }}</span>
            <span>{{ field.scope }}</span>
          </span>
        </button>
        <p v-if="!savedFields.length" class="empty-copy">
          No saved fields yet.
        </p>
      </div>
      <p v-if="modelValue" class="selection-lock">
        Save or cancel editing before choosing another field.
      </p>
      <p v-else class="list-help">
        Choose a field to inspect how it appears in product forms.
      </p>
    </aside>

    <section
      v-if="modelValue"
      class="field-editing pa-card"
      data-testid="field-editing"
    >
      <header class="editing-heading">
        <div>
          <p class="editor-state">
            {{ modelValue._rev ? "Editing saved field" : "New unsaved field" }}
          </p>
          <h2>{{ modelValue.label || "Untitled field" }}</h2>
          <p class="heading-key">{{ modelValue.key || "Key not set" }}</p>
        </div>
        <span class="status-stamp">{{ modelValue.status }}</span>
      </header>

      <div class="field-form-grid">
        <label>
          Label
          <input
            data-testid="field-label"
            :value="modelValue.label"
            :disabled="saving"
            @input="updateFromInput('label', $event)"
          >
        </label>
        <label>
          Key
          <input
            data-testid="field-key"
            :value="modelValue.key"
            :disabled="saving"
            @input="updateFromInput('key', $event)"
          >
        </label>
        <label class="renderer-field">
          Renderer
          <select
            data-testid="field-renderer"
            :value="modelValue.rendererId"
            :disabled="saving"
            @change="updateRenderer"
          >
            <option
              v-for="option in rendererOptions"
              :key="option.id"
              :value="option.id"
            >
              {{ option.label }} — {{ option.id }}{{ option.available ? "" : " (Unavailable)" }}
            </option>
          </select>
          <span
            v-if="!rendererAvailable"
            class="renderer-warning"
            data-testid="renderer-unavailable"
          >
            Choose an available renderer before saving this field.
          </span>
        </label>
        <label>
          Value type
          <select
            data-testid="field-value-type"
            :value="modelValue.valueType"
            :disabled="saving"
            @change="updateValueType"
          >
            <option value="string">String</option>
            <option value="number">Number</option>
            <option value="boolean">Boolean</option>
            <option value="money">Money</option>
            <option value="image">Image</option>
          </select>
        </label>
        <label>
          Cardinality
          <select
            data-testid="field-cardinality"
            :value="modelValue.cardinality"
            :disabled="saving"
            @change="updateCardinality"
          >
            <option value="one">One value</option>
            <option value="many">Multiple values</option>
          </select>
        </label>
        <label>
          Scope
          <select
            data-testid="field-scope"
            :value="modelValue.scope"
            :disabled="saving"
            @change="updateScope"
          >
            <option value="product">Product</option>
            <option value="sku">SKU</option>
            <option value="both">Product and SKU</option>
          </select>
        </label>
        <label>
          Status
          <select
            data-testid="field-status"
            :value="modelValue.status"
            :disabled="saving"
            @change="updateStatus"
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label class="wide-field">
          Description
          <textarea
            data-testid="field-description"
            :value="modelValue.description"
            :disabled="saving"
            rows="3"
            @input="updateFromInput('description', $event)"
          />
        </label>
        <label class="wide-field">
          Help text
          <textarea
            data-testid="field-help-text"
            :value="modelValue.helpText"
            :disabled="saving"
            rows="3"
            @input="updateFromInput('helpText', $event)"
          />
        </label>
      </div>

      <div class="boolean-options">
        <label data-testid="required-option" class="boolean-option">
          <input
            type="checkbox"
            :checked="modelValue.required"
            :disabled="saving"
            @change="updateBoolean('required', $event)"
          >
          <span>
            <strong>Required</strong>
            <small>Every matching product or SKU must provide a value.</small>
          </span>
        </label>
        <label data-testid="public-option" class="boolean-option">
          <input
            type="checkbox"
            :checked="modelValue.public"
            :disabled="saving"
            @change="updateBoolean('public', $event)"
          >
          <span>
            <strong>Public</strong>
            <small>Expose this value to storefront and public API readers.</small>
          </span>
        </label>
      </div>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div class="form-actions">
        <button
          data-testid="save-field"
          type="button"
          :disabled="saving || !rendererAvailable"
          @click="emit('save')"
        >
          {{ saving
            ? (modelValue._rev ? "Saving…" : "Adding…")
            : (modelValue._rev ? "Save field" : "Add field") }}
        </button>
        <button
          data-testid="cancel-editing"
          type="button"
          class="secondary"
          :disabled="saving"
          @click="emit('cancel')"
        >
          Cancel editing
        </button>
      </div>
    </section>

    <section
      v-else-if="selectedField"
      class="field-summary pa-card"
      data-testid="field-summary"
    >
      <header class="summary-heading">
        <div>
          <p class="summary-kicker">Current field definition</p>
          <h2>{{ selectedField.label }}</h2>
          <p class="heading-key">{{ selectedField.key }}</p>
        </div>
        <span class="status-stamp">{{ selectedField.status }}</span>
      </header>

      <dl class="summary-metrics">
        <div data-testid="summary-value-type">
          <dt>Value type</dt>
          <dd>{{ selectedField.valueType }}</dd>
        </div>
        <div data-testid="summary-scope">
          <dt>Scope</dt>
          <dd>{{ selectedField.scope }}</dd>
        </div>
        <div data-testid="summary-cardinality">
          <dt>Cardinality</dt>
          <dd>{{ selectedField.cardinality }}</dd>
        </div>
        <div data-testid="summary-status">
          <dt>Status</dt>
          <dd>{{ selectedField.status }}</dd>
        </div>
      </dl>

      <div class="summary-facts">
        <div data-testid="summary-renderer">
          <span>Renderer</span>
          <strong>
            {{ summaryRenderer?.label ?? selectedField.rendererId }}
            <code>{{ selectedField.rendererId }}</code>
          </strong>
        </div>
        <div data-testid="summary-required">
          <span>Required</span>
          <strong>{{ selectedField.required ? "Yes" : "No" }}</strong>
        </div>
        <div data-testid="summary-public">
          <span>Public</span>
          <strong>{{ selectedField.public ? "Yes" : "No" }}</strong>
        </div>
      </div>

      <div
        v-if="selectedField.description || selectedField.helpText"
        class="field-notes"
      >
        <section v-if="selectedField.description">
          <p class="summary-kicker">Description</p>
          <p>{{ selectedField.description }}</p>
        </section>
        <section v-if="selectedField.helpText">
          <p class="summary-kicker">Help text</p>
          <p>{{ selectedField.helpText }}</p>
        </section>
      </div>

      <div class="summary-actions">
        <p>
          Editing creates an isolated working copy. This overview stays read-only.
        </p>
        <button class="pa-button pa-button--primary" data-testid="edit-field" type="button" @click="emit('edit')">
          Edit field
        </button>
      </div>
    </section>

    <div v-else class="editor-empty pa-empty">
      <strong>No field selected</strong>
      <span>Create a new product field to begin.</span>
    </div>
  </div>
</template>

<style scoped>
.field-workbench {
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

.field-list-panel {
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

.saved-field-list {
  display: grid;
  border-top: 1px solid #b9ac9c;
}

.saved-field-list > button {
  display: grid;
  gap: 0.55rem;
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

.field-item-heading,
.field-item-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  min-width: 0;
}

.field-item-heading strong {
  overflow: hidden;
  font-size: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.field-item-heading code,
.heading-key,
.summary-facts code {
  color: var(--muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.68rem;
}

.field-item-meta span {
  color: var(--muted);
  font-size: 0.58rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.saved-field-list > button[aria-current="true"] {
  border-left-color: var(--proof);
  background: var(--paper-light);
}

.saved-field-list > button:focus-visible,
.form-actions button:focus-visible,
.summary-actions button:focus-visible {
  outline: 2px solid #1473e6;
  outline-offset: 2px;
}

.saved-field-list > button:disabled {
  cursor: not-allowed;
  opacity: 0.48;
}

.empty-copy,
.list-help,
.selection-lock {
  color: var(--muted);
  font-size: 0.75rem;
  line-height: 1.5;
}

.selection-lock {
  border-left: 2px solid var(--proof);
  padding-left: 0.65rem;
  color: var(--proof);
}

.field-editing,
.field-summary,
.editor-empty {
  min-width: 0;
  border-top: 3px solid var(--ink);
}

.field-editing,
.field-summary {
  background: var(--paper-light);
  padding: 1.5rem;
}

.editing-heading,
.summary-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid #b9ac9c;
  padding-bottom: 1.25rem;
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

.heading-key {
  margin: 0.55rem 0 0;
}

.status-stamp {
  border: 1px solid var(--ink);
  padding: 0.4rem 0.55rem;
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.field-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1.25rem;
}

.field-form-grid label {
  display: grid;
  align-content: start;
  gap: 0.45rem;
  color: var(--ink);
  font-size: 0.65rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.field-form-grid input,
.field-form-grid select,
.field-form-grid textarea {
  min-width: 0;
  border: 0;
  border-bottom: 1px solid var(--ink);
  border-radius: 0;
  background: transparent;
  padding: 0.7rem 0.15rem;
  color: var(--ink);
  font: inherit;
  line-height: 1.4;
  text-transform: none;
}

.field-form-grid textarea {
  resize: vertical;
}

.wide-field {
  grid-column: 1 / -1;
}

.renderer-warning {
  border-left: 2px solid var(--proof);
  padding-left: 0.55rem;
  color: #9d2f0c;
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: normal;
  line-height: 1.4;
  text-transform: none;
}

.boolean-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
  margin-top: 1.25rem;
}

.boolean-option {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-height: 44px;
  border: 1px solid #b9ac9c;
  background: var(--paper);
  padding: 0.65rem 0.75rem;
  cursor: pointer;
}

.boolean-option:focus-within {
  outline: 2px solid #1473e6;
  outline-offset: 2px;
}

.boolean-option input {
  flex: 0 0 auto;
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: var(--proof);
}

.boolean-option span {
  display: grid;
  gap: 0.15rem;
}

.boolean-option strong {
  font-size: 0.72rem;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.boolean-option small {
  color: var(--muted);
  font-size: 0.7rem;
  line-height: 1.35;
}

.boolean-option:has(input:disabled) {
  cursor: not-allowed;
  opacity: 0.55;
}

.form-actions,
.summary-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1.35rem;
}

.form-actions {
  border-top: 1px solid var(--pa-border);
  padding-top: 1rem;
}

.form-actions button,
.summary-actions button {
  border: 1px solid var(--ink);
  background: var(--ink);
  padding: 0.75rem 1rem;
  color: #fffaf1;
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

.form-actions button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.form-error {
  margin: 1rem 0 0;
  border-left: 3px solid #a22b16;
  background: #f7dfd8;
  padding: 0.8rem;
  color: #7e2010;
  font-size: 0.75rem;
  line-height: 1.4;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 1.5rem 0;
  border-block: 1px solid #b9ac9c;
}

.summary-metrics div {
  border-right: 1px solid #b9ac9c;
  padding: 1rem;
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
  font-size: clamp(1.15rem, 2.5vw, 1.7rem);
  font-weight: 750;
  overflow-wrap: anywhere;
}

.summary-facts {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr;
  gap: 1rem;
}

.summary-facts > div {
  display: grid;
  align-content: start;
  gap: 0.4rem;
}

.summary-facts strong {
  display: grid;
  gap: 0.25rem;
  overflow-wrap: anywhere;
  font-size: 0.82rem;
}

.field-notes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1.6rem;
  border-top: 1px solid var(--pa-border);
  padding-top: 1rem;
}

.field-notes p:last-child {
  margin: 0;
  color: var(--ink);
  font-size: 0.78rem;
  line-height: 1.55;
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
  .field-workbench {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .field-form-grid,
  .boolean-options,
  .summary-metrics,
  .summary-facts,
  .field-notes {
    grid-template-columns: 1fr;
  }

  .wide-field {
    grid-column: auto;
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
}
</style>
