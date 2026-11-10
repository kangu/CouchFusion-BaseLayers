<script setup lang="ts">
// The top of the order screen: where the order stands (badge and a three-step track) and the
// moves it can make from there, as buttons in each status's colour. Each button says what it
// does to stock, and saves the order with its new status at once.
import { computed } from "vue";
import Icon from "#admin-workspace/app/components/Icon.vue";
import { formatMoney, type ProductDocument } from "#products/utils/product";
import {
  ORDER_STATUS_LABELS,
  ORDER_TRANSITIONS,
  customerName,
  holdsStock,
  orderTotals,
  sellableTarget,
  transitionLabel,
  type Order,
  type OrderStatus,
} from "#products/utils/order";
import { ORDER_STATUS_ICONS, formatProductDate, transitionIcon } from "../../utils/products-admin";

type ListedProduct = Omit<ProductDocument, "description" | "shortDescription">;

const props = defineProps<{
  order: Order;
  /** The status the order is stored with; null while the order is new. */
  savedStatus: OrderStatus | null;
  products: ListedProduct[];
  saving: boolean;
  locale: string;
}>();
const emit = defineEmits<{ (event: "move", status: OrderStatus): void }>();

const current = computed<OrderStatus>(() => props.savedStatus ?? "pending");
const isNew = computed(() => props.savedStatus === null);

/** Units the order's lines would take from stock (only products whose stock is managed). */
const managedUnits = computed(() => {
  const byId = new Map(props.products.map((product) => [product.id, product]));
  return props.order.items.reduce((sum, item) => {
    const target = sellableTarget(byId.get(item.productId) as ProductDocument | undefined, item.variationId);
    return target?.manageStock ? sum + (item.quantity || 0) : sum;
  }, 0);
});

/** Units the stored order holds out of stock right now (what a cancel or refund gives back). */
const heldUnits = computed(() => props.order.items.reduce((sum, item) => sum + (item.stockReduced || 0), 0));

const stockEffect = (to: OrderStatus) => {
  const held = !isNew.value && holdsStock(current.value);
  const units = holdsStock(to) && !held ? managedUnits.value : !holdsStock(to) && held ? heldUnits.value : 0;
  if (!units) return "";
  const items = `${units} item${units === 1 ? "" : "s"}`;
  return holdsStock(to) ? `Takes ${items} from stock` : `Puts ${items} back in stock`;
};

/** A new order starts as Pending payment, or straight as paid. */
const moves = computed(() => {
  const targets: OrderStatus[] = isNew.value ? ["pending", "processing"] : ORDER_TRANSITIONS[current.value];
  return targets.map((to, index) => ({
    to,
    label: isNew.value ? (to === "pending" ? "Create order" : "Create as paid") : transitionLabel(current.value, to),
    icon: isNew.value && to === "pending" ? "mdi:plus-circle-outline" : transitionIcon(current.value, to),
    effect: stockEffect(to),
    primary: index === 0,
  }));
});

const STEPS: Array<{ id: OrderStatus; label: string }> = [
  { id: "pending", label: "Pending payment" },
  { id: "processing", label: "Processing" },
  { id: "completed", label: "Completed" },
];
const stepIndex = computed(() =>
  current.value === "completed" ? 2 : current.value === "processing" || current.value === "on-hold" ? 1 : 0,
);
const isClosed = computed(() => current.value === "cancelled" || current.value === "refunded");

const total = computed(() => formatMoney(orderTotals(props.order).total, props.order.currency, props.locale));
const confirmFor = (to: OrderStatus) => {
  if (to !== "cancelled" && to !== "refunded") return true;
  const effect = stockEffect(to);
  return window.confirm(`${transitionLabel(current.value, to)} #${props.order.number}?${effect ? ` ${effect}.` : ""}`);
};
const move = (to: OrderStatus) => {
  if (confirmFor(to)) emit("move", to);
};
</script>

<template>
  <section class="pa-box pos" :class="`pa-tone--${current}`" aria-labelledby="pos-title">
    <div class="pos__top">
      <div class="pos__identity">
        <h2 id="pos-title" class="pos__title">{{ isNew ? "New order" : `Order #${order.number}` }}</h2>
        <p class="pos__meta">
          <template v-if="!isNew">{{ customerName(order) }} · </template>{{ total }} · created {{ formatProductDate(order.createdAt) }}<template v-if="order.paidAt"> · paid {{ formatProductDate(order.paidAt) }}</template>
        </p>
      </div>
      <span v-if="!isNew" class="pos__badge pa-status" :class="`pa-tone--${current}`">
        <Icon :name="ORDER_STATUS_ICONS[current]!" size="1.05rem" />
        {{ ORDER_STATUS_LABELS[current] }}
      </span>
    </div>

    <ol v-if="!isNew" class="pos__track" :class="{ 'is-closed': isClosed }" aria-label="Order progress">
      <li
        v-for="(step, index) in STEPS"
        :key="step.id"
        :class="{ 'is-done': !isClosed && index < stepIndex, 'is-now': !isClosed && index === stepIndex }"
        :aria-current="!isClosed && index === stepIndex ? 'step' : undefined"
      >
        <span class="pos__dot" />
        <span>{{ index === 1 && current === "on-hold" ? "On hold" : step.label }}</span>
      </li>
    </ol>
    <p v-if="isClosed" class="pos__closed">
      This order is {{ ORDER_STATUS_LABELS[current].toLowerCase() }} and holds no stock.
    </p>

    <div class="pos__moves" role="group" :aria-label="isNew ? 'Create the order' : 'Change the order status'">
      <span class="pos__moves-label">{{ isNew ? "Create" : "Next step" }}</span>
      <button
        v-for="item in moves"
        :key="item.to"
        type="button"
        class="pos__move"
        :class="[`pa-tone--${item.to}`, { 'is-primary': item.primary }]"
        :disabled="saving"
        @click="move(item.to)"
      >
        <Icon :name="item.icon" size="1.2rem" class="pos__move-icon" />
        <span class="pos__move-text">
          <strong>{{ item.label }}</strong>
          <small>{{ item.effect || (isNew && item.to === "pending" ? "Waits for payment" : "No stock change") }}</small>
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.pos { display: grid; gap: 1rem; padding: 1.15rem 1.25rem; border-top: 3px solid var(--tone); }
.pos__top { display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; justify-content: space-between; }
.pos__identity { display: grid; gap: 0.2rem; min-width: 0; }
.pos__title { margin: 0; font-family: var(--aw-font-display, inherit); font-size: 1.35rem; font-weight: 650; letter-spacing: -0.02em; }
.pos__meta { margin: 0; color: var(--pa-muted); font-size: 0.8125rem; }
.pos__badge { padding: 0.35rem 0.8rem; font-size: 0.875rem; }

.pos__track { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 0; list-style: none; }
.pos__track li { position: relative; display: grid; gap: 0.4rem; justify-items: start; color: var(--pa-muted); font-size: 0.78rem; }
.pos__track li::before { content: ""; position: absolute; top: 0.4rem; right: 0; left: 0.9rem; height: 2px; background: var(--pa-line); }
.pos__track li:last-child::before { display: none; }
.pos__track li.is-done::before { background: var(--tone); }
.pos__dot { position: relative; z-index: 1; width: 0.85rem; height: 0.85rem; border: 2px solid var(--pa-line-strong); border-radius: 50%; background: var(--pa-surface); }
.pos__track li.is-done .pos__dot { border-color: var(--tone); background: var(--tone); }
.pos__track li.is-now { color: var(--pa-ink); font-weight: 600; }
.pos__track li.is-now .pos__dot { border-color: var(--tone); box-shadow: 0 0 0 4px var(--tone-soft); }
.pos__track.is-closed { opacity: 0.45; }
.pos__closed { margin: -0.4rem 0 0; color: var(--tone); font-size: 0.8125rem; font-weight: 500; }

.pos__moves { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: stretch; padding-top: 1rem; border-top: 1px solid var(--pa-line); }
.pos__moves-label { flex-basis: 100%; color: var(--pa-muted); font-family: var(--aw-font-label, ui-monospace, monospace); font-size: 0.6875rem; letter-spacing: 0.06em; text-transform: uppercase; }
.pos__move {
  display: inline-flex; gap: 0.6rem; align-items: center;
  min-height: 2.9rem; padding: 0.5rem 0.95rem 0.5rem 0.75rem;
  border: 1px solid color-mix(in srgb, var(--tone) 35%, transparent);
  border-radius: var(--pa-radius-sm);
  background: var(--tone-soft);
  color: var(--tone);
  font: inherit; text-align: left;
  cursor: pointer;
  transition: transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.pos__move.is-primary { border-color: var(--tone); background: var(--tone); color: #fff; }
.pos__move:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 3px 10px color-mix(in srgb, var(--tone) 22%, transparent); }
.pos__move:active:not(:disabled) { transform: translateY(0) scale(0.98); box-shadow: none; }
.pos__move:focus-visible { outline: 2px solid var(--tone); outline-offset: 2px; }
.pos__move:disabled { opacity: 0.55; cursor: default; }
.pos__move-icon { flex: none; }
.pos__move-text { display: grid; gap: 0.05rem; line-height: 1.25; }
.pos__move-text strong { font-size: 0.875rem; font-weight: 600; }
.pos__move-text small { font-size: 0.72rem; opacity: 0.85; }
@media (prefers-reduced-motion: reduce) { .pos__move { transition: none; } .pos__move:hover:not(:disabled), .pos__move:active:not(:disabled) { transform: none; } }
@media (max-width: 640px) {
  .pos__move { flex: 1 1 100%; }
  .pos__track li { font-size: 0.72rem; }
}
</style>
