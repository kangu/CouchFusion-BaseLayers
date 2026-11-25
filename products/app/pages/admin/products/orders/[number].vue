<script setup lang="ts">
// Products → Orders → Edit order.
import { computed, ref, watch } from "vue";
import type { ProductDocument } from "#products/utils/product";
import { ORDER_STATUS_LABELS, type OrderDocument, type OrderErrors, type OrderStatus } from "#products/utils/order";
import ProductsAdminPage from "../../../../components/products/ProductsAdminPage.vue";
import ProductsOrderEditor from "../../../../components/products/ProductsOrderEditor.vue";
import { readProductsApiError, freshProductsData } from "../../../../utils/products-admin";

definePageMeta({ layout: "admin-workspace", middleware: ["auth", "role-auth"], authAllowedRoles: ["admin"] });

const route = useRoute();
const number = computed(() => String(route.params.number));

const [{ data, error: loadError }, { data: productData, refresh: refreshProducts }] = await Promise.all([
  useFetch<{ order: OrderDocument }>(() => `/api/admin/products/orders/${number.value}`, { getCachedData: freshProductsData, key: `products-admin-order-${number.value}` }),
  useFetch<{ products: Array<Omit<ProductDocument, "description" | "shortDescription">> }>("/api/admin/products", {
    getCachedData: freshProductsData,
    key: "products-admin-order-catalog",
  }),
]);

// Optional invoicing (set by the app): the editor page that opens an order's invoice and the API
// that says whether the order already has one. Without them the order screen has no invoice link.
const settings = useRuntimeConfig().public.products ?? {};
const invoicePath = String(settings.orderInvoicePath ?? "");
const invoiceApi = String(settings.orderInvoiceApi ?? "");
const invoiceData = invoicePath && invoiceApi ? (await useFetch<{ invoice: { state: string; series: string; number: string } | null }>(
  () => `${invoiceApi}/${number.value}`,
  { getCachedData: freshProductsData, key: `products-admin-order-invoice-${number.value}` },
)).data : ref(null);
const INVOICE_STATES: Record<string, string> = {
  "local-draft": "Invoice draft",
  queued: "Invoice queued",
  issuing: "Invoice being issued",
  issued: "Invoice issued",
  review: "Invoice needs review",
};
const invoiceLabel = computed(() => {
  const invoice = invoiceData.value?.invoice;
  if (!invoice) return "Create invoice";
  const label = INVOICE_STATES[invoice.state] ?? "Invoice issued";
  return invoice.number ? [label, invoice.series, invoice.number].join(" ") : label;
});

// The screen works on a copy; the stored order stays in `data` until a save succeeds.
const order = ref<OrderDocument | null>(null);
watch(data, (value) => (order.value = value ? JSON.parse(JSON.stringify(value.order)) : null), { immediate: true });
useHead({ title: () => `Edit order #${number.value}` });

const newNote = ref("");
const errors = ref<OrderErrors>({});
const saving = ref(false);
const notice = ref<{ type: "success" | "error"; message: string } | null>(
  route.query.notice === "created" ? { type: "success", message: "Order created." } : null,
);
onMounted(() => {
  if (route.query.notice) useRouter().replace({ query: {} });
});

/** Unsaved edits: the working copy differs from the stored order. */
const dirty = computed(() => Boolean(order.value && data.value && JSON.stringify(order.value) !== JSON.stringify(data.value.order)));
const discard = () => {
  if (data.value) order.value = JSON.parse(JSON.stringify(data.value.order));
  errors.value = {};
};

/** Saves the order (with its edits); `status` moves it at the same time. */
const save = async (status?: OrderStatus) => {
  if (!order.value) return;
  const before = data.value?.order.status;
  const hadNote = Boolean(newNote.value.trim());
  const dirtyBefore = dirty.value;
  saving.value = true;
  notice.value = null;
  try {
    const { order: saved } = await $fetch<{ order: OrderDocument }>(`/api/admin/products/orders/${number.value}`, {
      method: "PUT",
      body: { ...order.value, status: status ?? order.value.status, newNote: newNote.value },
    });
    data.value = { order: saved };
    newNote.value = "";
    errors.value = {};
    notice.value = {
      type: "success",
      message: saved.status !== before ? `Order is now ${ORDER_STATUS_LABELS[saved.status]}.` : hadNote && !dirtyBefore ? "Note added." : "Order updated.",
    };
    // Stock may have moved: show the new quantities.
    await refreshProducts();
  } catch (error) {
    const problem = readProductsApiError(error);
    errors.value = problem.errors;
    notice.value = { type: "error", message: problem.message };
  } finally {
    saving.value = false;
  }
};

const remove = async () => {
  if (!window.confirm(`Delete order #${number.value} permanently? This cannot be undone.`)) return;
  saving.value = true;
  try {
    await $fetch(`/api/admin/products/orders/${number.value}`, { method: "DELETE" });
    await navigateTo("/admin/products/orders?notice=deleted");
  } catch (error) {
    notice.value = { type: "error", message: readProductsApiError(error).message };
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <ProductsAdminPage title="Edit order" :notice="notice" @dismiss="notice = null">
    <template #actions>
      <NuxtLink v-if="invoicePath && invoiceApi && order" :to="`${invoicePath}?order=${number}`" class="pa-btn">{{ invoiceLabel }}</NuxtLink>
      <NuxtLink to="/admin/products/orders/new" class="pa-btn">Add order</NuxtLink>
    </template>
    <p v-if="loadError" class="pa-notice pa-notice--error">
      {{ loadError.statusCode === 404 ? "This order does not exist. It may have been deleted." : `Could not load the order: ${loadError.message}` }}
      <NuxtLink to="/admin/products/orders" class="pa-link">Back to orders</NuxtLink>
    </p>
    <ProductsOrderEditor
      v-else-if="order"
      v-model="order"
      v-model:new-note="newNote"
      :products="productData?.products ?? []"
      :errors="errors"
      :saving="saving"
      :is-new="false"
      :saved-status="data?.order.status ?? null"
      :dirty="dirty"
      @save="save"
      @add-note="save()"
      @discard="discard"
      @delete="remove"
    />
  </ProductsAdminPage>
</template>
