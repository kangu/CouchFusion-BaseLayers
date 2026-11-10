<script setup lang="ts">
// Products → Edit product.
import { computed, ref, watch } from "vue";
import { formatMoney, type ProductCategory, type ProductDocument, type ProductErrors } from "#products/utils/product";
import { ORDER_STATUS_LABELS, type OrderStatus } from "#products/utils/order";
import ProductsAdminPage from "../../../components/products/ProductsAdminPage.vue";
import ProductsEditor from "../../../components/products/ProductsEditor.vue";
import { formatProductDate, readProductsApiError, freshProductsData } from "../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });

const route = useRoute();
const id = computed(() => String(route.params.id));

const [{ data, error: loadError }, { data: categoryData }] = await Promise.all([
  useFetch<{ product: ProductDocument }>(() => `/api/admin/products/${id.value}`, { getCachedData: freshProductsData, key: `products-admin-${id.value}` }),
  useFetch<{ categories: Array<ProductCategory & { depth: number }> }>("/api/admin/products/categories", {
    getCachedData: freshProductsData,
    key: "products-admin-categories",
  }),
]);

// Orders containing this product (sidebar box, linked to the Orders list).
const { data: orderData } = await useFetch<{
  orders: Array<{ number: number; status: OrderStatus; customer: string; createdAt: string; currency: string; total: number }>;
}>("/api/admin/products/orders", { getCachedData: freshProductsData, key: `products-admin-${id.value}-orders`, query: { product: id } });
const productOrders = computed(() => orderData.value?.orders ?? []);
const locale = String(useRuntimeConfig().public.products?.locale ?? "en-GB");

// The editor works on a copy; the stored version stays in `data` until a save succeeds.
const product = ref<ProductDocument | null>(null);
watch(data, (value) => (product.value = value ? JSON.parse(JSON.stringify(value.product)) : null), { immediate: true });

useHead({ title: () => (product.value?.name ? `Edit “${product.value.name}”` : "Edit product") });

const NOTICES: Record<string, string> = {
  published: "Product published.",
  saved: "Draft saved.",
  restored: "Product restored from the Trash.",
};
const errors = ref<ProductErrors>({});
const saving = ref(false);
const notice = ref<{ type: "success" | "error"; message: string } | null>(
  typeof route.query.notice === "string" && NOTICES[route.query.notice]
    ? { type: "success", message: NOTICES[route.query.notice]! }
    : null,
);
// The notice shows once; a reload should not repeat it.
onMounted(() => {
  if (route.query.notice) useRouter().replace({ query: {} });
});

const put = async (body: ProductDocument) => {
  const { product: saved } = await $fetch<{ product: ProductDocument }>(`/api/admin/products/${id.value}`, {
    method: "PUT",
    body,
  });
  data.value = { product: saved };
  errors.value = {};
  return saved;
};

const save = async (status: "published" | "draft") => {
  if (!product.value) return;
  const wasPublished = product.value.status === "published";
  saving.value = true;
  notice.value = null;
  try {
    await put({ ...product.value, status });
    notice.value = {
      type: "success",
      message: status === "published" ? (wasPublished ? "Product updated." : "Product published.") : "Draft saved.",
    };
  } catch (error) {
    const problem = readProductsApiError(error);
    errors.value = problem.errors;
    notice.value = { type: "error", message: problem.message };
  } finally {
    saving.value = false;
  }
};

const trash = async () => {
  if (!product.value || !data.value) return;
  saving.value = true;
  try {
    // Trash the stored version: unsaved edits are dropped, as in WordPress.
    await put({ ...data.value.product, status: "trash" });
    await navigateTo("/admin/products?notice=trashed");
  } catch (error) {
    notice.value = { type: "error", message: readProductsApiError(error).message };
  } finally {
    saving.value = false;
  }
};

const restore = async () => {
  if (!data.value) return;
  saving.value = true;
  try {
    await put({ ...data.value.product, status: "draft" });
    notice.value = { type: "success", message: NOTICES.restored! };
  } catch (error) {
    notice.value = { type: "error", message: readProductsApiError(error).message };
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <ProductsAdminPage title="Edit product" :notice="notice" @dismiss="notice = null">
    <template #actions>
      <NuxtLink to="/admin/products/new" class="pa-btn">Add new product</NuxtLink>
    </template>

    <p v-if="loadError" class="pa-notice pa-notice--error">
      {{ loadError.statusCode === 404 ? "This product does not exist. It may have been deleted." : `Could not load the product: ${loadError.message}` }}
      <NuxtLink to="/admin/products" class="pa-link">Back to all products</NuxtLink>
    </p>

    <div v-else-if="product?.status === 'trash'" class="pa-notice pa-notice--error">
      <span>You cannot edit this product because it is in the Trash. Restore it and try again.</span>
      <button type="button" class="pa-btn" :disabled="saving" @click="restore">Restore</button>
    </div>

    <ProductsEditor
      v-else-if="product"
      v-model="product"
      :categories="categoryData?.categories ?? []"
      :errors="errors"
      :saving="saving"
      :is-new="false"
      @save="save"
      @trash="trash"
    >
      <template #side>
        <section class="pa-box">
          <header class="pa-box__head"><h2 class="pa-box__title">Orders</h2></header>
          <div class="pa-box__body">
            <p v-if="!productOrders.length" class="pa-hint">No orders contain this product yet.</p>
            <ul v-else class="pp-orders">
              <li v-for="order in productOrders.slice(0, 5)" :key="order.number">
                <NuxtLink :to="`/admin/products/orders/${order.number}`" class="pa-link">#{{ order.number }} {{ order.customer }}</NuxtLink>
                <span class="pa-muted">{{ formatProductDate(order.createdAt) }} · {{ formatMoney(order.total, order.currency, locale) }}</span>
                <span class="pa-status" :class="`pa-tone--${order.status}`">{{ ORDER_STATUS_LABELS[order.status] }}</span>
              </li>
            </ul>
            <NuxtLink :to="{ path: '/admin/products/orders', query: { product: id } }" class="pa-link">
              {{ productOrders.length > 5 ? `View all ${productOrders.length} orders` : "View in Orders" }}
            </NuxtLink>
          </div>
        </section>
      </template>
    </ProductsEditor>
  </ProductsAdminPage>
</template>

<style scoped>
.pp-orders { display: grid; gap: 0.6rem; margin: 0; padding: 0; list-style: none; }
.pp-orders li { display: grid; gap: 0.2rem; justify-items: start; font-size: 0.8125rem; }
</style>
