<script setup lang="ts">
// The order screen. Top: where the order stands and the status moves (each saves at once).
// Main column: items (what the order is), customer, payment and the customer's note. Side: the
// order notes as a timeline. Other edits are saved from the bar that appears once something
// changed.
import { computed } from "vue";
import Icon from "#admin-workspace/app/components/Icon.vue";
import type { ProductDocument } from "#products/utils/product";
import {
  holdsStock,
  type Order,
  type OrderAddress,
  type OrderErrors,
  type OrderNote,
  type OrderStatus,
} from "#products/utils/order";
import { formatProductDate } from "../../utils/products-admin";
import ProductsOrderItems from "./ProductsOrderItems.vue";
import ProductsOrderStatus from "./ProductsOrderStatus.vue";

type ListedProduct = Omit<ProductDocument, "description" | "shortDescription">;

const order = defineModel<Order>({ required: true });
const newNote = defineModel<string>("newNote", { default: "" });
const props = defineProps<{
  products: ListedProduct[];
  errors: OrderErrors;
  saving: boolean;
  isNew: boolean;
  /** The status the order is stored with (null for a new order). */
  savedStatus: OrderStatus | null;
  /** Unsaved edits on a saved order. */
  dirty?: boolean;
}>();
const emit = defineEmits<{
  /** Save the order; with a status, move it there at the same time. */
  (event: "save", status?: OrderStatus): void;
  (event: "add-note"): void;
  (event: "discard"): void;
  (event: "delete"): void;
}>();

const locale = String(useRuntimeConfig().public.products?.locale ?? "en-GB");
const err = (path: string) => props.errors[path];

const ADDRESS_FIELDS: Array<{ key: keyof OrderAddress; label: string; wide?: boolean; type?: string; autocomplete?: string }> = [
  { key: "firstName", label: "First name", autocomplete: "given-name" },
  { key: "lastName", label: "Last name", autocomplete: "family-name" },
  { key: "company", label: "Company", wide: true, autocomplete: "organization" },
  { key: "address1", label: "Address line 1", wide: true, autocomplete: "address-line1" },
  { key: "address2", label: "Address line 2", wide: true, autocomplete: "address-line2" },
  { key: "city", label: "City", autocomplete: "address-level2" },
  { key: "postcode", label: "Postcode / ZIP", autocomplete: "postal-code" },
  { key: "state", label: "County / State", autocomplete: "address-level1" },
  { key: "country", label: "Country", autocomplete: "country-name" },
];

const copyBilling = () => {
  const { email: _email, ...billing } = order.value.billing;
  order.value.shipping = { ...order.value.shipping, ...billing };
};

const canDelete = computed(() => !props.isNew && props.savedStatus !== null && !holdsStock(props.savedStatus));
const notes = computed(() => [...order.value.notes].reverse());

/** What kind of entry a note is, for its icon. */
const noteKind = (note: OrderNote) =>
  !note.system
    ? { icon: "mdi:note-text-outline", tone: "admin" }
    : note.text.startsWith("Stock reduced")
      ? { icon: "mdi:package-down", tone: "stock" }
      : note.text.startsWith("Stock restored")
        ? { icon: "mdi:package-up", tone: "stock" }
        : { icon: "mdi:swap-horizontal", tone: "status" };
</script>

<template>
  <form class="poe" @submit.prevent="emit('save')">
    <ProductsOrderStatus
      class="poe__status"
      :order="order"
      :saved-status="savedStatus"
      :products="products"
      :saving="saving"
      :locale="locale"
      @move="emit('save', $event)"
    />

    <div class="poe__main">
      <ProductsOrderItems v-model="order" :products="products" :errors="errors" :locale="locale" />

      <section class="pa-box" aria-labelledby="poe-customer">
        <header class="pa-box__head">
          <h2 id="poe-customer" class="pa-box__title">Customer</h2>
        </header>
        <div class="pa-box__body poe__addresses">
          <fieldset class="poe__address">
            <legend class="poe__heading">Billing</legend>
            <label v-for="field in ADDRESS_FIELDS" :key="field.key" class="pa-field" :class="{ 'poe__wide': field.wide }">
              <span>{{ field.label }}</span>
              <input v-model="order.billing[field.key]" type="text" :autocomplete="field.autocomplete" />
            </label>
            <label class="pa-field poe__wide">
              <span>Email address</span>
              <input v-model="order.billing.email" type="email" autocomplete="email" :class="{ 'pa-invalid': err('billing.email') }" />
              <span v-if="err('billing.email')" class="pa-error">{{ err("billing.email") }}</span>
            </label>
            <label class="pa-field poe__wide">
              <span>Phone</span>
              <input v-model="order.billing.phone" type="tel" autocomplete="tel" />
            </label>
          </fieldset>

          <fieldset class="poe__address">
            <legend class="poe__heading">
              Shipping
              <button type="button" class="pa-link poe__copy" @click="copyBilling">
                <Icon name="mdi:content-copy" size="0.95rem" /> Copy billing address
              </button>
            </legend>
            <label v-for="field in ADDRESS_FIELDS" :key="field.key" class="pa-field" :class="{ 'poe__wide': field.wide }">
              <span>{{ field.label }}</span>
              <input v-model="order.shipping[field.key]" type="text" />
            </label>
            <label class="pa-field poe__wide">
              <span>Phone</span>
              <input v-model="order.shipping.phone" type="tel" />
            </label>
          </fieldset>
        </div>
      </section>

      <section class="pa-box" aria-labelledby="poe-payment">
        <header class="pa-box__head">
          <h2 id="poe-payment" class="pa-box__title">Payment and delivery note</h2>
        </header>
        <div class="pa-box__body poe__payment">
          <label class="pa-field">
            <span>Payment method</span>
            <input v-model="order.paymentMethod" type="text" list="poe-payment-methods" placeholder="e.g. Cash on delivery" />
            <datalist id="poe-payment-methods">
              <option value="Cash on delivery" />
              <option value="Direct bank transfer" />
              <option value="Card" />
            </datalist>
          </label>
          <label class="pa-field">
            <span>Customer provided note</span>
            <textarea v-model="order.customerNote" rows="3" placeholder="Notes about the order, e.g. special notes for delivery." />
          </label>
        </div>
      </section>
    </div>

    <aside class="poe__side">
      <section class="pa-box" aria-labelledby="poe-notes">
        <header class="pa-box__head"><h2 id="poe-notes" class="pa-box__title">Order notes</h2></header>
        <div class="pa-box__body">
          <div class="poe__add-note">
            <label class="pa-field">
              <span class="pa-sr">Add note</span>
              <textarea v-model="newNote" rows="2" placeholder="Add a private note for admins" />
            </label>
            <button v-if="!isNew" type="button" class="pa-btn" :disabled="saving || !newNote.trim()" @click="emit('add-note')">
              <Icon name="mdi:note-plus-outline" size="1rem" /> Add note
            </button>
            <p v-else class="pa-hint">Saved when you create the order.</p>
          </div>

          <ol v-if="notes.length" class="poe__notes">
            <li v-for="note in notes" :key="note.id" :class="`is-${noteKind(note).tone}`">
              <span class="poe__note-icon"><Icon :name="noteKind(note).icon" size="0.95rem" /></span>
              <div>
                <p>{{ note.text }}</p>
                <span class="pa-muted">{{ formatProductDate(note.date) }}{{ note.system ? "" : " · admin note" }}</span>
              </div>
            </li>
          </ol>
          <p v-else class="pa-hint">Status changes and stock movements are noted here.</p>
        </div>
      </section>

      <section v-if="!isNew" class="poe__danger">
        <button v-if="canDelete" type="button" class="pa-link pa-link--danger" :disabled="saving" @click="emit('delete')">
          <Icon name="mdi:trash-can-outline" size="1rem" /> Delete order permanently
        </button>
        <p v-else class="pa-hint">To delete this order, cancel or refund it first so its stock goes back.</p>
      </section>
    </aside>

    <div v-if="isNew" class="poe__savebar" role="region" aria-label="Create the order">
      <span>{{ order.items.length ? `${order.items.length} line${order.items.length === 1 ? "" : "s"} in this order` : "Add products to the order" }}</span>
      <div class="poe__savebar-actions">
        <button type="button" class="pa-btn" :disabled="saving" @click="emit('save', 'processing')">Create as paid</button>
        <button type="button" class="pa-btn pa-btn--primary" :disabled="saving" @click="emit('save', 'pending')">{{ saving ? "Saving…" : "Create order" }}</button>
      </div>
    </div>
    <div v-else-if="dirty" class="poe__savebar" role="region" aria-label="Unsaved changes">
      <span><Icon name="mdi:circle-medium" size="1.2rem" class="poe__savebar-dot" /> Unsaved changes</span>
      <div class="poe__savebar-actions">
        <button type="button" class="pa-link" :disabled="saving" @click="emit('discard')">Discard</button>
        <button type="submit" class="pa-btn pa-btn--primary" :disabled="saving">{{ saving ? "Saving…" : "Update order" }}</button>
      </div>
    </div>
  </form>
</template>

<style scoped>
.poe { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; gap: 1.25rem; align-items: start; }
.poe__status { grid-column: 1 / -1; }
.poe__main, .poe__side { display: grid; gap: 1.25rem; min-width: 0; }
.poe__side { position: sticky; top: 1rem; }
.poe__addresses { grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1.5rem; }
.poe__address { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; align-content: start; min-width: 0; margin: 0; padding: 0; border: 0; }
.poe__heading { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: baseline; justify-content: space-between; width: 100%; margin-bottom: 0.4rem; padding: 0; font-size: 0.875rem; font-weight: 600; }
.poe__copy { display: inline-flex; gap: 0.25rem; align-items: center; font-weight: 500; }
.poe__wide { grid-column: 1 / -1; }
.poe__payment { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: start; }

.poe__add-note { display: grid; gap: 0.5rem; justify-items: end; }
.poe__add-note .pa-field { width: 100%; }
.poe__add-note .pa-btn, .poe__danger .pa-link, .poe__copy { min-height: 2.25rem; }
.poe__add-note .pa-btn { gap: 0.35rem; }
.poe__notes { display: grid; gap: 0.15rem; max-height: 30rem; margin: 0.25rem 0 0; padding: 0; overflow-y: auto; list-style: none; }
.poe__notes li { position: relative; display: grid; grid-template-columns: 1.75rem minmax(0, 1fr); gap: 0.6rem; padding: 0.5rem 0; font-size: 0.8125rem; }
.poe__notes li:not(:last-child)::after { content: ""; position: absolute; top: 2.25rem; bottom: -0.4rem; left: 0.85rem; width: 1px; background: var(--pa-line); }
.poe__note-icon { display: grid; place-items: center; width: 1.75rem; height: 1.75rem; border-radius: 50%; background: var(--pa-sunken); color: var(--pa-muted); }
.poe__notes li.is-stock .poe__note-icon { background: #e3f4ea; color: #067647; }
.poe__notes li.is-admin .poe__note-icon { background: #fdf0d5; color: #9a5b00; }
.poe__notes p { margin: 0.2rem 0 0.15rem; line-height: 1.45; overflow-wrap: anywhere; }
.poe__notes .pa-muted { font-size: 0.72rem; }
.poe__danger { display: flex; padding: 0 0.25rem; }
.poe__danger .pa-link { display: inline-flex; gap: 0.35rem; align-items: center; }

.poe__savebar {
  position: sticky; bottom: 1rem; z-index: 5;
  grid-column: 1 / -1;
  display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; justify-content: space-between;
  padding: 0.65rem 0.75rem 0.65rem 1rem;
  border: 1px solid var(--pa-line-strong);
  border-radius: var(--pa-radius);
  background: var(--pa-surface);
  box-shadow: 0 8px 24px rgb(15 19 25 / 0.12);
  font-weight: 500;
}
.poe__savebar > span { display: inline-flex; align-items: center; }
.poe__savebar-dot { color: var(--pa-warn); }
.poe__savebar-actions { display: flex; gap: 1rem; align-items: center; }

@media (max-width: 1100px) {
  .poe { grid-template-columns: minmax(0, 1fr); }
  .poe__side { position: static; }
}
@media (max-width: 640px) {
  .poe__payment { grid-template-columns: minmax(0, 1fr); }
  .poe__address { grid-template-columns: minmax(0, 1fr); }
  .poe__savebar-actions { flex: 1; justify-content: flex-end; }
  .poe__savebar .pa-btn, .poe__add-note .pa-btn { min-height: 2.75rem; }
}
</style>
