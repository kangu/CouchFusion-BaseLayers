<script setup lang="ts">
// The items box of an order: its lines (linked to the products), "Add product(s)" from the
// catalog, shipping and the totals. Shows each line's stock so the admin sees what is left.
import { computed, nextTick, ref } from "vue";
import { formatMoney, matchesSearch, type ProductDocument } from "#products/utils/product";
import {
  holdsStock,
  orderTotals,
  sellableTarget,
  type Order,
  type OrderErrors,
} from "#products/utils/order";

type ListedProduct = Omit<ProductDocument, "description" | "shortDescription">;

const order = defineModel<Order>({ required: true });
const props = defineProps<{ products: ListedProduct[]; errors: OrderErrors; locale: string }>();

const byId = computed(() => new Map(props.products.map((product) => [product.id, product])));
const money = (value: number) => formatMoney(value, order.value.currency, props.locale);
const totals = computed(() => orderTotals(order.value));
const err = (path: string) => props.errors[path];

/** Every simple product and enabled variation that can go in an order. */
const sellables = computed(() =>
  props.products
    .filter((product) => product.status !== "trash")
    .flatMap((product) => {
      const ids = product.productType === "variable" ? product.variations.filter((v) => v.enabled).map((v) => v.id) : [null];
      return ids.map((variationId) => ({
        productId: product.id,
        variationId,
        globalUniqueId: product.globalUniqueId ?? "",
        target: sellableTarget(product as ProductDocument, variationId)!,
      }));
    })
    .filter((item) => item.target),
);

const search = ref("");
const picking = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);
const startPicking = async () => {
  picking.value = true;
  await nextTick();
  searchInput.value?.focus();
};
const results = computed(() => {
  return sellables.value
    .filter((item) => matchesSearch(search.value, item.target.name, item.target.sku, item.globalUniqueId))
    .slice(0, 20);
});

const stockLine = (productId: string, variationId: string | null, reduced: number) => {
  const target = sellableTarget(byId.value.get(productId) as ProductDocument | undefined, variationId);
  if (!target) return { text: "Product deleted", missing: true };
  if (!target.manageStock) return { text: "Stock not managed", missing: false };
  const held = reduced ? ` · this order holds ${reduced}` : "";
  return { text: `${target.stockQuantity ?? 0} in stock${held}`, missing: false };
};

const add = (item: (typeof sellables.value)[number]) => {
  const existing = order.value.items.find((line) => line.productId === item.productId && line.variationId === item.variationId);
  if (existing) existing.quantity += 1;
  else {
    order.value.items = [
      ...order.value.items,
      {
        id: globalThis.crypto.randomUUID(),
        productId: item.productId,
        variationId: item.variationId,
        name: item.target.name,
        sku: item.target.sku,
        quantity: 1,
        price: item.target.price ?? 0,
        stockReduced: 0,
      },
    ];
  }
  search.value = "";
};

const remove = (index: number) => {
  order.value.items = order.value.items.filter((_, i) => i !== index);
};

const toNumber = (event: Event) => {
  const value = (event.target as HTMLInputElement).value;
  return value === "" ? 0 : Number(value);
};
</script>

<template>
  <section class="pa-box poi">
    <header class="pa-box__head">
      <h2 class="pa-box__title">Items</h2>
      <span v-if="holdsStock(order.status)" class="pa-muted">These items are taken out of stock while the order is {{ order.status === "on-hold" ? "on hold" : order.status }}.</span>
      <span v-else class="pa-muted">Stock is taken when the order is Processing, On hold or Completed.</span>
    </header>

    <div class="pa-table-wrap poi__table">
      <table class="pa-table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Cost</th>
            <th scope="col">Qty</th>
            <th scope="col">Total</th>
            <th scope="col"><span class="pa-sr">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(item, index) in order.items" :key="item.id">
            <td class="poi__item">
              <NuxtLink v-if="byId.has(item.productId)" :to="`/admin/products/${item.productId}`" class="pa-link"><strong>{{ item.name }}</strong></NuxtLink>
              <strong v-else>{{ item.name }}</strong>
              <div class="pa-muted poi__meta">
                <span v-if="item.sku">SKU: {{ item.sku }} · </span>
                <span :class="{ 'poi__missing': stockLine(item.productId, item.variationId, item.stockReduced).missing }">{{ stockLine(item.productId, item.variationId, item.stockReduced).text }}</span>
              </div>
              <p v-if="err(`items.${index}.productId`)" class="pa-error">{{ err(`items.${index}.productId`) }}</p>
            </td>
            <td>
              <input :value="item.price" type="number" min="0" step="0.01" class="poi__price" :aria-label="`Cost of ${item.name}`" :class="{ 'pa-invalid': err(`items.${index}.price`) }" @input="item.price = toNumber($event)" />
              <p v-if="err(`items.${index}.price`)" class="pa-error">{{ err(`items.${index}.price`) }}</p>
            </td>
            <td>
              <input v-model.number="item.quantity" type="number" min="1" step="1" class="poi__qty" :aria-label="`Quantity of ${item.name}`" :class="{ 'pa-invalid': err(`items.${index}.quantity`) }" />
              <p v-if="err(`items.${index}.quantity`)" class="pa-error">{{ err(`items.${index}.quantity`) }}</p>
            </td>
            <td class="poi__total">{{ money(item.price * (item.quantity || 0)) }}</td>
            <td><button type="button" class="pa-link pa-link--danger" :aria-label="`Remove ${item.name}`" @click="remove(index)">×</button></td>
          </tr>
          <tr v-if="!order.items.length">
            <td colspan="5" class="pa-empty">No items yet. Add products below.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pa-box__body poi__foot">
      <div class="poi__add">
        <button v-if="!picking" type="button" class="pa-btn" @click="startPicking">Add product(s)</button>
        <template v-else>
          <div class="poi__search">
            <input ref="searchInput" v-model="search" type="search" placeholder="Search products by name, SKU or ISBN" aria-label="Search products to add" />
            <button type="button" class="pa-link" @click="picking = false; search = ''">Done</button>
          </div>
          <ul class="poi__results">
            <li v-for="item in results" :key="`${item.productId}#${item.variationId}`">
              <button type="button" @click="add(item)">
                <span><strong>{{ item.target.name }}</strong><span v-if="item.target.sku" class="pa-muted"> · {{ item.target.sku }}</span></span>
                <span class="pa-muted">
                  {{ item.target.price === null ? "no price" : money(item.target.price) }}
                  · {{ item.target.manageStock ? `${item.target.stockQuantity ?? 0} in stock` : "stock not managed" }}
                </span>
              </button>
            </li>
            <li v-if="!results.length" class="pa-muted poi__none">No products match.</li>
          </ul>
        </template>
      </div>

      <dl class="poi__totals">
        <div><dt>Items subtotal:</dt><dd>{{ money(totals.subtotal) }}</dd></div>
        <div>
          <dt><label for="poi-shipping">Shipping:</label></dt>
          <dd>
            <input id="poi-shipping" :value="order.shippingTotal" type="number" min="0" step="0.01" :class="{ 'pa-invalid': err('shippingTotal') }" @input="order.shippingTotal = toNumber($event)" />
          </dd>
        </div>
        <div class="poi__grand"><dt>Order total:</dt><dd>{{ money(totals.total) }}</dd></div>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.poi__table { border: 0; border-radius: 0; }
.poi__item { min-width: 14rem; }
.poi__meta { margin-top: 0.2rem; font-size: 0.78rem; }
.poi__missing { color: var(--pa-bad); }
.poi__price { width: 7rem; }
.poi__qty { width: 4.5rem; }
.poi__total { white-space: nowrap; font-weight: 600; }
.poi__foot { grid-template-columns: minmax(0, 1fr) auto; align-items: start; border-top: 1px solid var(--pa-line); }
.poi__add { display: grid; gap: 0.5rem; justify-items: start; min-width: 0; }
.poi__search { display: flex; gap: 0.75rem; align-items: center; width: min(28rem, 100%); }
.poi__results { display: grid; width: min(32rem, 100%); max-height: 16rem; margin: 0; padding: 0; overflow-y: auto; border: 1px solid var(--pa-line); border-radius: var(--pa-radius-sm); list-style: none; }
.poi__results button { display: grid; gap: 0.15rem; width: 100%; padding: 0.5rem 0.7rem; border: 0; border-bottom: 1px solid var(--pa-line); background: var(--pa-surface); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.poi__results button:hover { background: var(--pa-accent-soft); }
.poi__none { padding: 0.6rem 0.7rem; }
.poi__totals { display: grid; gap: 0.4rem; min-width: 16rem; margin: 0; }
.poi__totals div { display: flex; gap: 1rem; align-items: center; justify-content: space-between; }
.poi__totals dd { margin: 0; text-align: right; }
.poi__totals input { width: 7rem; text-align: right; }
.poi__grand { padding-top: 0.4rem; border-top: 1px solid var(--pa-line); font-size: 1rem; font-weight: 700; }
@media (max-width: 720px) { .poi__foot { grid-template-columns: minmax(0, 1fr); } }
</style>
