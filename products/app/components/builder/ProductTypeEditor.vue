<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type {
  ProductTypeDocument,
  ProductTypeForm,
} from "../../types/schema";
import { slugifyProductTypeName } from "../../utils/product-type-editor";
import ProductFormBuilder from "./ProductFormBuilder.vue";

const props = withDefaults(
  defineProps<{
    modelValue: ProductTypeDocument;
    saving?: boolean;
    deleting?: boolean;
    error?: string;
  }>(),
  { saving: false, deleting: false, error: "" },
);

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductTypeDocument): void;
}>();

const slugCustomized = ref(false);
const identity = computed(
  () => `${props.modelValue.id}:${props.modelValue._rev ?? "new"}`,
);

watch(identity, () => {
  slugCustomized.value = false;
});

const update = (patch: Partial<ProductTypeDocument>) => {
  if (props.saving || props.deleting) return;
  emit("update:modelValue", { ...props.modelValue, ...patch });
};

const updateName = (event: Event) => {
  const name = (event.target as HTMLInputElement).value;
  update({
    name,
    ...(!props.modelValue._rev && !slugCustomized.value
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

const updateForm = (form: ProductTypeForm) => update({ form });
</script>

<template>
  <section
    class="type-editor pa-stack"
    data-testid="type-editing"
  >
    <div class="editing-details pa-card">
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
          <span>Name</span>
          <input
            data-testid="type-name"
            :value="modelValue.name"
            :disabled="saving || deleting"
            @input="updateName"
          >
        </label>
        <label>
          <span>Slug</span>
          <input
            data-testid="type-slug"
            :value="modelValue.slug"
            :disabled="saving || deleting"
            @input="updateSlug"
          >
        </label>
        <label>
          <span>Commerce mode</span>
          <select
            :value="modelValue.commerceMode"
            :disabled="saving || deleting"
            @change="updateCommerceMode"
          >
            <option value="simple">Simple / one SKU</option>
            <option value="variant">Product with SKUs</option>
          </select>
        </label>
      </div>

      <p v-if="error" class="form-error pa-alert" role="alert">
        {{ error }}
      </p>
    </div>

    <ProductFormBuilder
      :model-value="modelValue.form"
      :readonly="saving || deleting"
      @update:model-value="updateForm"
    />
  </section>
</template>

<style scoped>
.type-editor {
  display: grid;
  gap: 1.25rem;
  width: 100%;
  min-width: 0;
}

.editing-details {
  display: grid;
  gap: 1.25rem;
  padding: clamp(1.15rem, 3vw, 1.75rem);
}

.editing-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.editor-state {
  margin: 0 0 0.35rem;
  color: var(--pa-accent);
  font-size: 0.7rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.editing-heading h2 {
  margin: 0;
  color: var(--pa-text);
  font-size: clamp(1.4rem, 3vw, 2rem);
  letter-spacing: -0.03em;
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

.identity-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}

.identity-fields label {
  display: grid;
  gap: 0.4rem;
}

.identity-fields label > span {
  color: var(--pa-text);
  font-size: 0.8rem;
  font-weight: 700;
}

.form-error {
  margin: 0;
}

@media (max-width: 760px) {
  .editing-heading {
    flex-direction: column;
  }

  .identity-fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
