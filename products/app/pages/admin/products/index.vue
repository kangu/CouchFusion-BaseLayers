<script setup lang="ts">
// Products → All products: WooCommerce's list (status tabs, search, category filter,
// image / name / SKU / stock / price / categories / date).
import { computed, ref, watch } from "vue";
import {
  STATUS_LABELS,
  STOCK_STATUS_LABELS,
  formatMoney,
  priceSummary,
  stockSummary,
  type Product,
  type ProductCategory,
  type ProductDocument,
} from "#products/utils/product";
import ProductsAdminPage from "../../../components/products/ProductsAdminPage.vue";
import { formatProductDate, readProductsApiError, freshProductsData } from "../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });
useHead({ title: "Products" });

type ListedProduct = Omit<ProductDocument, "description" | "shortDescription">;
type Counts = { all: number; published: number; draft: number; trash: number };

const route = useRoute();
const router = useRouter();
const status = computed(() => (typeof route.query.status === "string" ? route.query.status : "all"));
const category = computed(() => (typeof route.query.category === "string" ? route.query.category : ""));
const search = computed(() => (typeof route.query.search === "string" ? route.query.search : ""));
const searchDraft = ref(search.value);
watch(search, (value) => (searchDraft.value = value));

const { data, pending, error, refresh } = await useFetch<{ products: ListedProduct[]; counts: Counts }>(
  "/api/admin/products",
  { getCachedData: freshProductsData, key: "products-admin-list", query: { status, category, search } },
);
const { data: categoryData } = await useFetch<{ categories: Array<ProductCategory & { depth: number; count: number }> }>(
  "/api/admin/products/categories",
  { getCachedData: freshProductsData, key: "products-admin-categories" },
);

const settings = useRuntimeConfig().public.products ?? {};
const currency = String(settings.currency ?? "EUR");
const locale = String(settings.locale ?? "en-GB");
const money = (value: number | null) => formatMoney(value, currency, locale);
const products = computed(() => data.value?.products ?? []);
const counts = computed<Counts>(() => data.value?.counts ?? { all: 0, published: 0, draft: 0, trash: 0 });
const categoryNames = computed(() => new Map((categoryData.value?.categories ?? []).map((item) => [item.id, item.name])));

const tabs = computed(() =>
  (
    [
      ["all", "All"],
      ["published", "Published"],
      ["draft", "Drafts"],
      ["trash", "Trash"],
    ] as const
  ).filter(([id]) => id === "all" || counts.value[id] > 0 || status.value === id),
);

const setQuery = (patch: Record<string, string>) => {
  const query: Record<string, string> = { status: status.value, category: category.value, search: search.value, ...patch };
  router.replace({ query: Object.fromEntries(Object.entries(query).filter(([key, value]) => value && !(key === "status" && value === "all"))) });
};

const NOTICES: Record<string, string> = {
  trashed: "1 product moved to the Trash.",
  restored: "1 product restored from the Trash.",
  deleted: "1 product permanently deleted.",
};
const notice = ref<{ type: "success" | "error"; message: string } | null>(
  typeof route.query.notice === "string" && NOTICES[route.query.notice]
    ? { type: "success", message: NOTICES[route.query.notice]! }
    : null,
);
onMounted(() => {
  if (route.query.notice) setQuery({});
});

const busyId = ref("");
const act = async (product: ListedProduct, action: "trash" | "restore" | "delete") => {
  if (action === "delete" && !window.confirm(`Delete “${product.name}” permanently? This cannot be undone.`)) return;
  busyId.value = product.id;
  notice.value = null;
  try {
    if (action === "delete") {
      await $fetch(`/api/admin/products/${product.id}`, { method: "DELETE" });
    } else {
      // The list leaves out the long texts, so change the status on the full stored product.
      const { product: stored } = await $fetch<{ product: ProductDocument }>(`/api/admin/products/${product.id}`);
      await $fetch(`/api/admin/products/${product.id}`, {
        method: "PUT",
        body: { ...stored, status: action === "trash" ? "trash" : "draft" },
      });
    }
    notice.value = { type: "success", message: NOTICES[action === "trash" ? "trashed" : action === "restore" ? "restored" : "deleted"]! };
    await refresh();
  } catch (cause) {
    notice.value = { type: "error", message: `Could not update “${product.name}”: ${readProductsApiError(cause).message}` };
  } finally {
    busyId.value = "";
  }
};

const priceText = (product: ListedProduct) => {
  const price = priceSummary(product as Product);
  if (product.productType === "variable") {
    if (price.min === null) return { main: "—" };
    return { main: price.min === price.max ? money(price.min) : `${money(price.min)} – ${money(price.max)}` };
  }
  if (price.sale !== null) return { old: money(price.regular), main: money(price.sale) };
  return { main: money(price.regular) };
};

const stockText = (product: ListedProduct) => {
  const stock = stockSummary(product as Product);
  return { status: stock.status, label: STOCK_STATUS_LABELS[stock.status], quantity: stock.quantity };
};
</script>

<template>
  <ProductsAdminPage title-in-shell title="Products" :notice="notice" @dismiss="notice = null">
    <template #actions>
      <NuxtLink to="/admin/products/new" class="pa-btn">Add new product</NuxtLink>
    </template>

    <div class="pl__bar">
      <nav class="pl__tabs" aria-label="Filter by status">
        <NuxtLink
          v-for="[id, label] in tabs"
          :key="id"
          :to="{ query: { ...(id === 'all' ? {} : { status: id }), ...(category ? { category } : {}), ...(search ? { search } : {}) } }"
          :class="{ 'is-on': status === id }"
        >
          {{ label }} <span class="pa-muted">({{ counts[id] }})</span>
        </NuxtLink>
      </nav>
      <form class="pl__filters" role="search" @submit.prevent="setQuery({ search: searchDraft.trim() })">
        <select :value="category" aria-label="Filter by category" @change="setQuery({ category: ($event.target as HTMLSelectElement).value })">
          <option value="">All categories</option>
          <option v-for="item in categoryData?.categories ?? []" :key="item.id" :value="item.id">
            {{ "— ".repeat(item.depth) }}{{ item.name }} ({{ item.count }})
          </option>
        </select>
        <input v-model="searchDraft" type="search" placeholder="Name or SKU" aria-label="Search products" />
        <button type="submit" class="pa-btn">Search products</button>
      </form>
    </div>

    <p v-if="error" class="pa-notice pa-notice--error">Could not load the products: {{ error.message }}</p>

    <div v-else class="pa-table-wrap">
      <table class="pa-table pl__table">
        <thead>
          <tr>
            <th scope="col"><span class="pa-sr">Image</span></th>
            <th scope="col">Name</th>
            <th scope="col">Status</th>
            <th scope="col">SKU</th>
            <th scope="col">Stock</th>
            <th scope="col">Price</th>
            <th scope="col">Categories</th>
            <th scope="col">Date</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="product in products" :key="product.id" data-testid="product-row">
            <td class="pl__thumb">
              <span class="pa-thumb" :style="product.image ? { backgroundImage: `url(&quot;${product.image}&quot;)` } : undefined" />
            </td>
            <td class="pl__name">
              <NuxtLink v-if="product.status !== 'trash'" :to="`/admin/products/${product.id}`" class="pl__title">{{ product.name }}</NuxtLink>
              <strong v-else class="pl__title">{{ product.name }}</strong>
              <span v-if="product.featured" class="pl__star" title="Featured">★</span>
              <div class="pl__row-actions">
                <template v-if="product.status === 'trash'">
                  <button type="button" class="pa-link" :disabled="busyId === product.id" @click="act(product, 'restore')">Restore</button>
                  <button type="button" class="pa-link pa-link--danger" :disabled="busyId === product.id" @click="act(product, 'delete')">Delete permanently</button>
                </template>
                <template v-else>
                  <NuxtLink :to="`/admin/products/${product.id}`" class="pa-link">Edit</NuxtLink>
                  <button type="button" class="pa-link pa-link--danger" :disabled="busyId === product.id" @click="act(product, 'trash')">Trash</button>
                </template>
                <span class="pa-muted">{{ product.productType === "variable" ? `Variable · ${product.variations.length} variations` : "Simple" }}</span>
              </div>
            </td>
            <td>
              <span class="pa-badge" :class="`pa-badge--${product.status}`">{{ STATUS_LABELS[product.status] }}</span>
            </td>
            <td><code v-if="product.sku">{{ product.sku }}</code><span v-else class="pa-muted">–</span></td>
            <td>
              <span class="pa-badge" :class="`pa-badge--${stockText(product).status}`">{{ stockText(product).label }}</span>
              <span v-if="stockText(product).quantity !== null" class="pa-muted"> ({{ stockText(product).quantity }})</span>
            </td>
            <td class="pl__price">
              <del v-if="priceText(product).old" class="pa-muted">{{ priceText(product).old }}</del>
              {{ priceText(product).main }}
            </td>
            <td>
              <template v-if="product.categoryIds.some((id) => categoryNames.has(id))">
                {{ product.categoryIds.map((id) => categoryNames.get(id)).filter(Boolean).join(", ") }}
              </template>
              <span v-else class="pa-muted">–</span>
            </td>
            <td class="pl__date">
              <span class="pa-muted">{{ product.status === "published" ? "Published" : "Last modified" }}</span><br />
              {{ formatProductDate(product.status === "published" ? product.publishedAt : product.updatedAt) }}
            </td>
          </tr>
          <tr v-if="!pending && !products.length">
            <td colspan="8" class="pa-empty">
              <template v-if="search || category">No products found.</template>
              <template v-else-if="status === 'trash'">No products found in the Trash.</template>
              <template v-else>
                No products yet. <NuxtLink to="/admin/products/new" class="pa-link">Add your first product</NuxtLink>.
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </ProductsAdminPage>
</template>

<style scoped>
.pl__bar { display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; justify-content: space-between; }
.pl__tabs { display: flex; flex-wrap: wrap; gap: 0.25rem 0.9rem; font-size: 0.8125rem; }
.pl__tabs a { color: var(--pa-accent-text); text-decoration: none; }
.pl__tabs a.is-on { color: var(--pa-ink); font-weight: 600; }
.pl__filters { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.pl__filters select { width: auto; }
.pl__filters input { width: 14rem; }
.pl__filters :is(select, input, button) { flex: 0 0 auto; }
.pl__thumb { width: 3.5rem; }
.pl__name { min-width: 14rem; }
.pl__title { color: var(--pa-accent-text); font-weight: 600; text-decoration: none; }
a.pl__title:hover { text-decoration: underline; }
.pl__star { margin-left: 0.35rem; color: #d4a017; }
.pl__row-actions { display: flex; flex-wrap: wrap; gap: 0.2rem 0.75rem; margin-top: 0.3rem; font-size: 0.78rem; }
.pl__price { white-space: nowrap; }
.pl__price del { margin-right: 0.25rem; }
.pl__date { white-space: nowrap; font-size: 0.8125rem; }
.pl__table code { font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.78rem; }
</style>
