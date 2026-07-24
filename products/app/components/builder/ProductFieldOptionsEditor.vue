<script setup lang="ts">
import type { ProductFieldOption } from "../../types/schema";
import { slugifyProductFieldLabel } from "../../utils/product-type-fields";

const props = withDefaults(defineProps<{
  options: ProductFieldOption[];
  readonly?: boolean;
}>(), { readonly: false });

const emit = defineEmits<{
  (event: "update", value: ProductFieldOption[]): void;
}>();

const updateOption = (
  index: number,
  patch: Partial<ProductFieldOption>,
) => {
  const options = props.options.map((option, optionIndex) =>
    optionIndex === index ? { ...option, ...patch } : option,
  );
  emit("update", options);
};

const updateLabel = (index: number, label: string) => {
  const option = props.options[index];
  if (!option) return;
  const previousGeneratedValue = slugifyProductFieldLabel(option.label);
  updateOption(index, {
    label,
    ...(option.value === previousGeneratedValue
      ? { value: slugifyProductFieldLabel(label) }
      : {}),
  });
};

const addOption = () => {
  let sequence = props.options.length + 1;
  const values = new Set(props.options.map((option) => option.value));
  while (values.has(`option_${sequence}`)) sequence += 1;
  emit("update", [
    ...props.options,
    { label: `Option ${sequence}`, value: `option_${sequence}` },
  ]);
};

const removeOption = (index: number) =>
  emit("update", props.options.filter((_, optionIndex) => optionIndex !== index));
</script>

<template>
  <fieldset class="field-options">
    <div class="field-options__heading">
      <legend>Options</legend>
      <button
        type="button"
        :disabled="readonly"
        data-testid="add-field-option"
        @click="addOption"
      >
        Add option
      </button>
    </div>
    <div v-if="options.length" class="field-options__list">
      <div
        v-for="(option, index) in options"
        :key="`${index}-${option.value}`"
        class="field-options__row"
      >
        <label>
          <span>Label</span>
          <input
            :value="option.label"
            :disabled="readonly"
            :data-testid="`field-option-label-${index}`"
            @input="updateLabel(index, ($event.target as HTMLInputElement).value)"
          >
        </label>
        <label>
          <span>Value</span>
          <input
            :value="option.value"
            :disabled="readonly"
            :data-testid="`field-option-value-${index}`"
            @input="updateOption(index, { value: ($event.target as HTMLInputElement).value })"
          >
        </label>
        <button
          type="button"
          class="field-options__remove"
          :disabled="readonly"
          :aria-label="`Remove ${option.label}`"
          @click="removeOption(index)"
        >
          Remove
        </button>
      </div>
    </div>
    <p v-else>Add the values authors can choose from.</p>
  </fieldset>
</template>

<style scoped>
.field-options { display: grid; gap: .75rem; margin: 0; padding: 0; border: 0; }
.field-options__heading { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.field-options legend { color: var(--pa-text); font-size: .8rem; font-weight: 700; }
.field-options button { min-height: 2.5rem; border: 1px solid var(--pa-border-strong); border-radius: var(--pa-radius-sm); background: var(--pa-surface); padding: .45rem .7rem; color: var(--pa-text); font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.field-options__list { display: grid; gap: .65rem; }
.field-options__row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)) auto; gap: .65rem; align-items: end; }
.field-options label { display: grid; gap: .35rem; }
.field-options label span { color: var(--pa-text-muted); font-size: .72rem; font-weight: 650; }
.field-options__remove { color: var(--pa-danger) !important; }
.field-options p { margin: 0; color: var(--pa-text-muted); font-size: .8rem; }
@media (max-width: 620px) {
  .field-options__row { grid-template-columns: minmax(0, 1fr); }
  .field-options__remove { justify-self: start; }
}
</style>
