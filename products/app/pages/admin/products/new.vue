<script setup lang="ts">
// Products → Add new product.
import { ref } from "vue";
import { emptyProduct, type ProductCategory, type ProductErrors } from "#products/utils/product";
import ProductsAdminPage from "../../../components/products/ProductsAdminPage.vue";
import ProductsEditor from "../../../components/products/ProductsEditor.vue";
import { readProductsApiError, freshProductsData } from "../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
useHead({ title: "Add new product" });

const { data: categoryData } = await useFetch<{ categories: Array<ProductCategory & { depth: number }> }>(
  "/api/admin/products/categories",
  { getCachedData: freshProductsData, key: "products-admin-categories" },
);

const product = ref(emptyProduct());
const errors = ref<ProductErrors>({});
const saving = ref(false);
const notice = ref<{ type: "error"; message: string } | null>(null);

const save = async (status: "published" | "draft") => {
  saving.value = true;
  notice.value = null;
  try {
    const { product: saved } = await $fetch<{ product: { id: string } }>("/api/admin/products", {
      method: "POST",
      body: { ...product.value, status },
    });
    await navigateTo(`/admin/products/${saved.id}?notice=${status === "published" ? "published" : "saved"}`);
  } catch (error) {
    const problem = readProductsApiError(error);
    errors.value = problem.errors;
    notice.value = { type: "error", message: problem.message };
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <ProductsAdminPage title="Add new product" :notice="notice" @dismiss="notice = null">
    <ProductsEditor
      v-model="product"
      :categories="categoryData?.categories ?? []"
      :errors="errors"
      :saving="saving"
      is-new
      @save="save"
    />
  </ProductsAdminPage>
</template>
