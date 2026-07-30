<script setup lang="ts">
import { ref } from "vue";
import type { ProductTypeDocument } from "../../../../types/schema";
import ProductTypeFormActions from "../../../../components/builder/ProductTypeFormActions.vue";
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
  const slugs = new Set(store.productTypes.map((type) => type.slug));
  let sequence = 1;
  while (slugs.has(`product-type-${sequence}`)) sequence += 1;
  return sequence;
};

onMounted(async () => {
  await store.loadWorkspace();
  draft.value = createProductTypeDraft(
    crypto.randomUUID(),
    nextSequence(),
  );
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
      <ProductTypeFormActions
        :saving="store.saving"
        :disabled="!draft"
        @save="save"
        @cancel="cancel"
      />
    </template>

    <template v-if="draft">
      <ProductTypeEditor
        v-model="draft"
        :saving="store.saving"
        :error="error"
      />
      <ProductTypeFormActions
        class="form-actions"
        :saving="store.saving"
        @save="save"
        @cancel="cancel"
      />
    </template>
    <div v-else class="pa-empty">
      Loading Product Type editor…
    </div>
  </ProductAdminFrame>
</template>
