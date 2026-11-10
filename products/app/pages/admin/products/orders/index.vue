<script setup lang="ts">
// Products → Orders: WooCommerce's order list (status tabs, search, Order / Date / Status /
// Items / Total). `?product=<id>` shows the orders containing one product.
import { computed, ref, watch } from "vue";
import { formatMoney } from "#products/utils/product";
import { ORDER_STATUSES, ORDER_STATUS_LABELS, type OrderStatus } from "#products/utils/order";
import ProductsAdminPage from "../../../../components/products/ProductsAdminPage.vue";
import { formatProductDate, freshProductsData } from "../../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
useHead({ title: "Orders" });

interface ListedOrder {
  number: number;
  status: OrderStatus;
  customer: string;
  email: string;
  createdAt: string;
  currency: string;
  itemCount: number;
  items: Array<{ name: string; quantity: number }>;
  total: number;
}

const route = useRoute();
const router = useRouter();
const queryValue = (key: string) => computed(() => (typeof route.query[key] === "string" ? (route.query[key] as string) : ""));
const status = computed(() => queryValue("status").value || "all");
const search = queryValue("search");
const product = queryValue("product");
const searchDraft = ref(search.value);
watch(search, (value) => (searchDraft.value = value));

const { data, pending, error } = await useFetch<{ orders: ListedOrder[]; counts: Record<string, number> }>(
  "/api/admin/products/orders",
  { getCachedData: freshProductsData, key: "products-admin-orders", query: { status, search, product } },
);
const { data: productData } = await useFetch<{ product: { name: string } }>(
  () => `/api/admin/products/${product.value || "none"}`,
  { getCachedData: freshProductsData, key: "products-admin-orders-product", immediate: Boolean(product.value), watch: [product] },
);

const locale = String(useRuntimeConfig().public.products?.locale ?? "en-GB");
const orders = computed(() => data.value?.orders ?? []);
const counts = computed(() => data.value?.counts ?? {});
const tabs = computed(() =>
  [["all", "All"] as const, ...ORDER_STATUSES.map((value) => [value, ORDER_STATUS_LABELS[value]] as const)].filter(
    ([id]) => id === "all" || (counts.value[id] ?? 0) > 0 || status.value === id,
  ),
);

const setQuery = (patch: Record<string, string>) => {
  const query: Record<string, string> = { status: status.value, search: search.value, product: product.value, ...patch };
  router.replace({ query: Object.fromEntries(Object.entries(query).filter(([key, value]) => value && !(key === "status" && value === "all"))) });
};
const tabQuery = (id: string) => ({
  ...(id === "all" ? {} : { status: id }),
  ...(search.value ? { search: search.value } : {}),
  ...(product.value ? { product: product.value } : {}),
});

const notice = ref<{ type: "success"; message: string } | null>(
  route.query.notice === "deleted" ? { type: "success", message: "1 order permanently deleted." } : null,
);
onMounted(() => {
  if (route.query.notice) setQuery({});
});

const itemsText = (order: ListedOrder) =>
  order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ") || "—";
</script>

<template>
  <ProductsAdminPage title-in-shell title="Orders" :notice="notice" @dismiss="notice = null">
    <template #actions>
      <NuxtLink to="/admin/products/orders/new" class="pa-btn">Add order</NuxtLink>
    </template>

    <p v-if="product" class="po__filter">
      Orders containing <strong>{{ productData?.product.name ?? "this product" }}</strong>
      <button type="button" class="pa-link" @click="setQuery({ product: '' })">Show all orders</button>
    </p>

    <div class="po__bar">
      <nav class="po__tabs" aria-label="Filter by status">
        <NuxtLink v-for="[id, label] in tabs" :key="id" :to="{ query: tabQuery(id) }" :class="{ 'is-on': status === id }">
          {{ label }} <span class="pa-muted">({{ counts[id] ?? 0 }})</span>
        </NuxtLink>
      </nav>
      <form class="po__search" role="search" @submit.prevent="setQuery({ search: searchDraft.trim() })">
        <input v-model="searchDraft" type="search" placeholder="Order #, customer, email, product" aria-label="Search orders" />
        <button type="submit" class="pa-btn">Search orders</button>
      </form>
    </div>

    <p v-if="error" class="pa-notice pa-notice--error">Could not load the orders: {{ error.message }}</p>
    <div v-else class="pa-table-wrap">
      <table class="pa-table">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Date</th>
            <th scope="col">Status</th>
            <th scope="col">Items</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="order in orders" :key="order.number" data-testid="order-row">
            <td>
              <NuxtLink :to="`/admin/products/orders/${order.number}`" class="po__title">#{{ order.number }} {{ order.customer }}</NuxtLink>
              <div v-if="order.email" class="pa-muted po__email">{{ order.email }}</div>
            </td>
            <td class="po__nowrap">{{ formatProductDate(order.createdAt) }}</td>
            <td><span class="pa-status" :class="`pa-tone--${order.status}`">{{ ORDER_STATUS_LABELS[order.status] }}</span></td>
            <td class="po__items">{{ itemsText(order) }}</td>
            <td class="po__nowrap"><strong>{{ formatMoney(order.total, order.currency, locale) }}</strong></td>
          </tr>
          <tr v-if="!pending && !orders.length">
            <td colspan="5" class="pa-empty">
              <template v-if="search || product || status !== 'all'">No orders found.</template>
              <template v-else>No orders yet. <NuxtLink to="/admin/products/orders/new" class="pa-link">Add the first order</NuxtLink>.</template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </ProductsAdminPage>
</template>

<style scoped>
.po__filter { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 0; }
.po__bar { display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; justify-content: space-between; }
.po__tabs { display: flex; flex-wrap: wrap; gap: 0.25rem 0.9rem; font-size: 0.8125rem; }
.po__tabs a { color: var(--pa-accent-text); text-decoration: none; }
.po__tabs a.is-on { color: var(--pa-ink); font-weight: 600; }
.po__search { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.po__search input { width: 16rem; }
.po__title { color: var(--pa-accent-text); font-weight: 600; text-decoration: none; }
.po__title:hover { text-decoration: underline; }
.po__email { font-size: 0.78rem; }
.po__items { max-width: 22rem; color: var(--pa-muted); font-size: 0.8125rem; }
.po__nowrap { white-space: nowrap; }
</style>
