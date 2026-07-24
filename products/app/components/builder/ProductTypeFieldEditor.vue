<script setup lang="ts">
import type {
  ProductCoreFieldType,
  ProductTypeField,
} from "../../types/schema";
import {
  productCoreFieldMetadata,
  slugifyProductFieldLabel,
} from "../../utils/product-type-fields";
import ProductFieldOptionsEditor from "./ProductFieldOptionsEditor.vue";

const props = withDefaults(defineProps<{
  field: ProductTypeField;
  sectionId: string;
  sectionOptions: Array<{ id: string; label: string }>;
  readonly?: boolean;
}>(), { readonly: false });

const emit = defineEmits<{
  (event: "update", value: ProductTypeField): void;
  (event: "remove"): void;
  (event: "move", delta: number): void;
  (event: "move-to-section", sectionId: string): void;
}>();

const coreTypes = Object.entries(productCoreFieldMetadata) as Array<
  [ProductCoreFieldType, (typeof productCoreFieldMetadata)[ProductCoreFieldType]]
>;

const update = (patch: Partial<ProductTypeField>) =>
  emit("update", { ...props.field, ...patch });

const updateLabel = (label: string) => {
  const generatedKey = slugifyProductFieldLabel(props.field.label);
  update({
    label,
    ...(props.field.key === generatedKey
      ? { key: slugifyProductFieldLabel(label) }
      : {}),
  });
};

const updateFieldType = (fieldType: ProductCoreFieldType) =>
  update({
    fieldType,
    ...(fieldType === "sku" ? { scope: "sku" as const } : {}),
    ...(!["select", "multiselect"].includes(fieldType) ? { options: [] } : {}),
  });
</script>

<template>
  <article class="type-field pa-panel" :data-field-id="field.id">
    <header class="type-field__heading">
      <div>
        <span>Embedded field</span>
        <strong>{{ field.label || "Untitled field" }}</strong>
        <code>{{ field.key || field.id }}</code>
      </div>
      <div class="type-field__actions">
        <button
          type="button"
          :disabled="readonly"
          :data-testid="`move-field-up-${field.id}`"
          aria-label="Move field up"
          @click="emit('move', -1)"
        >
          ↑
        </button>
        <button
          type="button"
          :disabled="readonly"
          :data-testid="`move-field-down-${field.id}`"
          aria-label="Move field down"
          @click="emit('move', 1)"
        >
          ↓
        </button>
        <button
          type="button"
          class="type-field__remove"
          :disabled="readonly"
          :data-testid="`remove-field-${field.id}`"
          @click="emit('remove')"
        >
          Remove
        </button>
      </div>
    </header>

    <div class="type-field__grid">
      <label>
        <span>Label</span>
        <input
          :value="field.label"
          :disabled="readonly"
          :data-testid="`field-label-${field.id}`"
          @input="updateLabel(($event.target as HTMLInputElement).value)"
        >
      </label>
      <label>
        <span>Key</span>
        <input
          :value="field.key"
          :disabled="readonly"
          :data-testid="`field-key-${field.id}`"
          @input="update({ key: ($event.target as HTMLInputElement).value })"
        >
      </label>
      <label>
        <span>Core field type</span>
        <select
          :value="field.fieldType"
          :disabled="readonly"
          :data-testid="`field-type-${field.id}`"
          @change="updateFieldType(($event.target as HTMLSelectElement).value as ProductCoreFieldType)"
        >
          <option v-for="[value, metadata] in coreTypes" :key="value" :value="value">
            {{ metadata.label }}
          </option>
        </select>
      </label>
      <label>
        <span>Scope</span>
        <select
          :value="field.scope"
          :disabled="readonly || field.fieldType === 'sku'"
          :data-testid="`field-scope-${field.id}`"
          @change="update({ scope: ($event.target as HTMLSelectElement).value as ProductTypeField['scope'] })"
        >
          <option value="product">Product</option>
          <option value="sku">SKU</option>
        </select>
      </label>
      <label>
        <span>Width</span>
        <select
          :value="field.width"
          :disabled="readonly"
          :data-testid="`field-width-${field.id}`"
          @change="update({ width: ($event.target as HTMLSelectElement).value as ProductTypeField['width'] })"
        >
          <option value="full">Full</option>
          <option value="half">Half</option>
          <option value="third">Third</option>
        </select>
      </label>
      <label>
        <span>Move to section</span>
        <select
          :value="sectionId"
          :disabled="readonly || sectionOptions.length < 2"
          :data-testid="`move-field-section-${field.id}`"
          @change="emit('move-to-section', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="section in sectionOptions" :key="section.id" :value="section.id">
            {{ section.label }}
          </option>
        </select>
      </label>
      <label class="type-field__wide">
        <span>Help text</span>
        <input
          :value="field.helpText"
          :disabled="readonly"
          :data-testid="`field-help-${field.id}`"
          @input="update({ helpText: ($event.target as HTMLInputElement).value })"
        >
      </label>
    </div>

    <div class="type-field__flags">
      <label>
        <input
          type="checkbox"
          :checked="field.required"
          :disabled="readonly"
          :data-testid="`field-required-${field.id}`"
          @change="update({ required: ($event.target as HTMLInputElement).checked })"
        >
        <span><strong>Required</strong><small>A value must be provided.</small></span>
      </label>
      <label>
        <input
          type="checkbox"
          :checked="field.public"
          :disabled="readonly"
          :data-testid="`field-public-${field.id}`"
          @change="update({ public: ($event.target as HTMLInputElement).checked })"
        >
        <span><strong>Public</strong><small>Expose through public catalog APIs.</small></span>
      </label>
      <label>
        <input
          type="checkbox"
          :checked="field.visible"
          :disabled="readonly"
          :data-testid="`field-visible-${field.id}`"
          @change="update({ visible: ($event.target as HTMLInputElement).checked })"
        >
        <span><strong>Visible</strong><small>Render this field in product forms.</small></span>
      </label>
    </div>

    <ProductFieldOptionsEditor
      v-if="field.fieldType === 'select' || field.fieldType === 'multiselect'"
      :options="field.options"
      :readonly="readonly"
      @update="update({ options: $event })"
    />
  </article>
</template>

<style scoped>
.type-field { display: grid; gap: 1rem; padding: 1rem; }
.type-field__heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.type-field__heading > div:first-child { display: grid; gap: .2rem; min-width: 0; }
.type-field__heading span { color: var(--pa-accent); font-size: .7rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
.type-field__heading strong { color: var(--pa-text); font-size: 1rem; }
.type-field__heading code { color: var(--pa-text-muted); font-size: .72rem; }
.type-field__actions { display: flex; flex-wrap: wrap; gap: .4rem; }
.type-field__actions button { min-height: 2.5rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: .45rem .65rem; color: var(--pa-text); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.type-field__remove { color: var(--pa-danger) !important; }
.type-field__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .85rem; }
.type-field__grid label { display: grid; gap: .4rem; min-width: 0; }
.type-field__grid label > span { color: var(--pa-text); font-size: .78rem; font-weight: 700; }
.type-field__wide { grid-column: 1 / -1; }
.type-field__flags { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .65rem; }
.type-field__flags label { display: flex; min-height: 4.25rem; align-items: flex-start; gap: .65rem; border: 1px solid var(--pa-border); border-radius: var(--pa-radius-sm); padding: .75rem; cursor: pointer; }
.type-field__flags input { width: 1.1rem; height: 1.1rem; margin: .1rem 0 0; flex: 0 0 auto; }
.type-field__flags span { display: grid; gap: .2rem; }
.type-field__flags strong { color: var(--pa-text); font-size: .78rem; }
.type-field__flags small { color: var(--pa-text-muted); font-size: .72rem; line-height: 1.35; }
@media (max-width: 700px) {
  .type-field__heading { flex-direction: column; }
  .type-field__grid, .type-field__flags { grid-template-columns: minmax(0, 1fr); }
  .type-field__wide { grid-column: auto; }
}
</style>
