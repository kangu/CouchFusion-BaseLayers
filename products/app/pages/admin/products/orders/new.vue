<script setup lang="ts">
// Products → Orders → Add order.
import { ref } from "vue";
import type { ProductDocument } from "#products/utils/product";
import { emptyOrder, type OrderDocument, type OrderErrors, type OrderStatus } from "#products/utils/order";
import ProductsAdminPage from "../../../../components/products/ProductsAdminPage.vue";
import ProductsOrderEditor from "../../../../components/products/ProductsOrderEditor.vue";
import { readProductsApiError, freshProductsData } from "../../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
useHead({ title: "Add order" });

const { data: productData } = await useFetch<{ products: Array<Omit<ProductDocument, "description" | "shortDescription">> }>(
  "/api/admin/products",
  { getCachedData: freshProductsData, key: "products-admin-order-catalog" },
);

const order = ref(emptyOrder(String(useRuntimeConfig().public.products?.currency ?? "EUR")));
const newNote = ref("");
const errors = ref<OrderErrors>({});
const saving = ref(false);
const notice = ref<{ type: "error"; message: string } | null>(null);

const save = async (status: OrderStatus = "pending") => {
  saving.value = true;
  notice.value = null;
  try {
    const { order: saved } = await $fetch<{ order: OrderDocument }>("/api/admin/products/orders", {
      method: "POST",
      body: { ...order.value, status, newNote: newNote.value },
    });
    await navigateTo(`/admin/products/orders/${saved.number}?notice=created`);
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
  <ProductsAdminPage title="Add order" :notice="notice" @dismiss="notice = null">
    <ProductsOrderEditor
      v-model="order"
      v-model:new-note="newNote"
      :products="productData?.products ?? []"
      :errors="errors"
      :saving="saving"
      is-new
      :saved-status="null"
      @save="save"
    />
  </ProductsAdminPage>
</template>
