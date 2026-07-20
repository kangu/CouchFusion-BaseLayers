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
  (event: "save"): void;
  (event: "delete"): void;
}>();

const slugCustomized = ref(false);
const identity = computed(
  () => `${props.modelValue?.id ?? "none"}:${props.modelValue?._rev ?? "new"}`,
);

watch(identity, () => {
  slugCustomized.value = false;
});

const update = (patch: Partial<ProductTypeDocument>) => {
  if (!props.modelValue) return;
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
  <div class="type-workbench">
    <aside class="type-panel">
      <label>
        Saved types
        <select
          data-testid="saved-types"
          :disabled="savedTypes.length === 0"
          :value="modelValue?._rev ? modelValue.id : ''"
          @change="emit('select', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">
            {{ savedTypes.length ? "Choose a saved type…" : "No saved types yet" }}
          </option>
          <option v-for="type in savedTypes" :key="type.id" :value="type.id">
            {{ type.name }} · {{ type.commerceMode }}
          </option>
        </select>
      </label>

      <template v-if="modelValue">
        <p class="editor-state" data-testid="type-state">
          {{ modelValue._rev ? "Editing saved type" : "New unsaved type" }}
        </p>
        <label>
          Name
          <input
            data-testid="type-name"
            :value="modelValue.name"
            @input="updateName"
          >
        </label>
        <label>
          Slug
          <input
            data-testid="type-slug"
            :value="modelValue.slug"
            @input="updateSlug"
          >
        </label>
        <label>
          Commerce mode
          <select :value="modelValue.commerceMode" @change="updateCommerceMode">
            <option value="simple">Simple / one SKU</option>
            <option value="variant">Product with SKUs</option>
          </select>
        </label>
        <fieldset>
          <legend>Reusable fragments</legend>
          <p v-if="!fragments.length" class="muted">No reusable fragments yet.</p>
          <label
            v-for="fragment in fragments"
            :key="fragment.id"
            class="fragment-choice"
          >
            <input
              type="checkbox"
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
      </template>

      <p v-else class="empty-copy">
        Select a saved type or start a new one from the page action.
      </p>
    </aside>

    <ProductFormBuilder
      v-if="modelValue"
      :model-value="modelValue.localLayout"
      :definitions="fields"
      :fragments="fragments"
      @update:model-value="updateLayout"
    />
    <div v-else class="editor-empty">
      <strong>No type selected</strong>
      <span>Choose a saved type or create a new product form.</span>
    </div>
  </div>
</template>

<style scoped>
.type-workbench{display:grid;grid-template-columns:19rem minmax(0,1fr);gap:1.5rem}.type-panel{display:grid;align-content:start;gap:1rem;border-top:3px solid #28231e;background:#eee6da;padding:1.1rem}.type-panel label{display:grid;gap:.5rem;font-size:.65rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase}.type-panel input,.type-panel select{min-width:0;border:0;border-bottom:1px solid #302a24;background:transparent;padding:.65rem 0;color:#28231e}.type-panel select:disabled{color:#7f7468}.editor-state{margin:0;border-left:3px solid #d9480f;padding:.4rem .65rem;color:#d9480f;font-size:.65rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.type-panel fieldset{display:grid;gap:.55rem;border:1px solid #c9beaf;padding:.8rem}.type-panel legend{padding:0 .35rem;font-size:.65rem;font-weight:800;text-transform:uppercase}.fragment-choice{display:flex!important;align-items:center;text-transform:none!important}.fragment-choice input{width:auto}.muted,.empty-copy{margin:0;color:#7e7367;font-size:.75rem;line-height:1.5}.form-actions{display:grid;grid-template-columns:1fr;gap:.5rem;border-top:2px solid #28231e;padding-top:1rem}.form-actions button{border:1px solid #28231e;background:#28231e;color:#fffaf1;padding:.75rem;font-size:.68rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}.form-actions .danger{background:transparent;color:#a52b12}.form-actions button:disabled{opacity:.45;cursor:not-allowed}.form-error{margin:0;border:1px solid #d9480f;background:#fff4ed;padding:.7rem;color:#9d2f0c;font-size:.75rem;line-height:1.4}.editor-empty{display:grid;place-content:center;gap:.5rem;min-height:20rem;border:1px dashed #baad9d;background:#f2ece2;text-align:center}.editor-empty strong{font:600 1.4rem/1 Georgia,serif}.editor-empty span{color:#83776a;font-size:.8rem}@media(max-width:850px){.type-workbench{grid-template-columns:1fr}}
</style>
