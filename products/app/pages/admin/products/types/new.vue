<script setup lang="ts">
import { ref } from "vue";
import type { ProductTypeDocument } from "../../../../types/schema";
import ProductTypeEditor from "../../../../components/builder/ProductTypeEditor.vue";
import ProductAdminFrame from "../../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../../stores/product-schema";
import { createProductTypeDraft } from "../../../../utils/product-type-editor";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const store = useProductSchemaStore();
const draft = ref<ProductTypeDocument | null>(null);
const error = ref("");

const nextSequence = (): number => {
  const ids = new Set(store.productTypes.map((type) => type.id));
  let sequence = 1;
  while (ids.has(`product-type-${sequence}`)) sequence += 1;
  return sequence;
};

onMounted(async () => {
  await store.loadWorkspace();
  draft.value = createProductTypeDraft(nextSequence());
});

const messageFrom = (value: unknown): string =>
  value instanceof Error ? value.message : String(value);

const save = async () => {
  if (!draft.value) return;
  error.value = "";
  try {
    const saved = await store.saveType(draft.value);
    await navigateTo({
      path: "/admin/products/types",
      query: { type: saved.id },
    });
  } catch (cause) {
    error.value = messageFrom(cause);
  }
};

const cancel = async () => {
  await navigateTo("/admin/products/types");
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Product form architecture"
    title="New product type"
    description="Create sections and compose them from embedded core fields."
  >
    <template #actions>
      <button
        class="pa-button pa-button--secondary"
        type="button"
        :disabled="store.saving"
        @click="cancel"
      >
        Cancel
      </button>
      <button
        class="pa-button pa-button--primary"
        data-testid="save-type"
        type="button"
        :disabled="!draft || store.saving"
        @click="save"
      >
        {{ store.saving ? "Adding…" : "Add type" }}
      </button>
    </template>

    <ProductTypeEditor
      v-if="draft"
      v-model="draft"
      :saving="store.saving"
      :error="error"
    />
    <div v-else class="pa-empty">
      Loading Product Type editor…
    </div>
  </ProductAdminFrame>
</template>
