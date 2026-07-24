<script setup lang="ts">
import { computed, ref } from "vue";
import ProductTypeOverview from "../../../../components/builder/ProductTypeOverview.vue";
import ProductAdminFrame from "../../../../components/editor/ProductAdminFrame.vue";
import { useProductSchemaStore } from "../../../../stores/product-schema";
import { chooseProductTypeId } from "../../../../utils/product-type-workbench";

definePageMeta({
  layout: "admin-workspace",
  middleware: ["auth", "role-auth"],
  authAllowedRoles: ["admin"],
});

const route = useRoute();
const store = useProductSchemaStore();
const selectedTypeId = ref<string | null>(null);

const selectedType = computed(() =>
  store.productTypes.find((type) => type.id === selectedTypeId.value) ?? null,
);

onMounted(async () => {
  await store.loadWorkspace();
  const preferred = typeof route.query.type === "string"
    ? route.query.type
    : null;
  selectedTypeId.value = chooseProductTypeId(store.productTypes, preferred);
});

const selectType = (id: string) => {
  selectedTypeId.value = chooseProductTypeId(store.productTypes, id);
};

const editType = async (id: string) => {
  await navigateTo(
    `/admin/products/types/${encodeURIComponent(id)}/edit`,
  );
};
</script>

<template>
  <ProductAdminFrame
    eyebrow="Product form architecture"
    title="Product types"
    description="Compose sections and core fields into immediately usable product forms."
  >
    <template #actions>
      <NuxtLink
        class="pa-button pa-button--primary"
        to="/admin/products/types/new"
      >
        New type
      </NuxtLink>
    </template>
    <ProductTypeOverview
      :selected-type="selectedType"
      :saved-types="store.productTypes"
      @select="selectType"
      @edit="editType"
    />
  </ProductAdminFrame>
</template>
