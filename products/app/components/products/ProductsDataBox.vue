<script setup lang="ts">
// WooCommerce's "Product data" box: Simple / Variable dropdown, then the tabs General,
// Inventory, Shipping, Attributes and Variations.
import { computed, ref, watch } from "vue";
import { STOCK_STATUS_LABELS, TAX_CLASS_LABELS, type Product, type TaxClass, type ProductErrors, type StockStatus } from "#products/utils/product";
import ProductsVariations from "./ProductsVariations.vue";

const product = defineModel<Product>({ required: true });
const props = defineProps<{ errors: ProductErrors }>();

const settings = useRuntimeConfig().public.products ?? {};
const currency = String(settings.currency ?? "EUR");
const locale = String(settings.locale ?? "en-GB");
const weightUnit = String(settings.weightUnit ?? "kg");
const dimensionUnit = String(settings.dimensionUnit ?? "cm");

type Tab = "general" | "inventory" | "shipping" | "attributes" | "variations";
const TAB_FIELDS: Record<Tab, string[]> = {
  general: ["regularPrice", "salePrice"],
  inventory: ["sku", "stockQuantity"],
  shipping: ["weight", "dimensions"],
  attributes: ["attributes"],
  variations: ["variations"],
};

const isVariable = computed(() => product.value.productType === "variable");
const tabs = computed(() =>
  (
    [
      ["general", "General"],
      ["inventory", "Inventory"],
      ["shipping", "Shipping"],
      ["attributes", "Attributes"],
      ["variations", "Variations"],
    ] as Array<[Tab, string]>
  ).filter(([id]) => (isVariable.value ? id !== "general" : id !== "variations")),
);
const tab = ref<Tab>(isVariable.value ? "inventory" : "general");

const tabHasError = (id: Tab) =>
  Object.keys(props.errors).some((key) => TAB_FIELDS[id].some((field) => key === field || key.startsWith(`${field}.`)));

// Jump to the first tab with a problem after a failed save.
watch(
  () => props.errors,
  () => {
    const first = tabs.value.find(([id]) => tabHasError(id));
    if (first) tab.value = first[0];
  },
);

watch(isVariable, (variable) => {
  if (!tabs.value.some(([id]) => id === tab.value)) tab.value = variable ? "inventory" : "general";
});

const changeType = (event: Event) => {
  const select = event.target as HTMLSelectElement;
  const next = select.value as Product["productType"];
  const count = product.value.variations.length;
  if (next === "simple" && count && !window.confirm(`A simple product has no variations: its ${count} variation${count === 1 ? "" : "s"} will be removed when you save. Continue?`)) {
    select.value = product.value.productType;
    return;
  }
  product.value.productType = next;
};

const err = (path: string) => props.errors[path];
const toNumber = (event: Event) => {
  const value = (event.target as HTMLInputElement).value;
  return value === "" ? null : Number(value);
};

// Attribute values are typed as "Red | Blue | Green", as in WooCommerce.
const setOptions = (index: number, event: Event) => {
  const attribute = product.value.attributes[index];
  if (!attribute) return;
  attribute.options = [
    ...new Set((event.target as HTMLInputElement).value.split("|").map((value) => value.trim()).filter(Boolean)),
  ];
};
const addAttribute = () => {
  product.value.attributes = [
    ...product.value.attributes,
    { name: "", options: [], visible: true, variation: isVariable.value },
  ];
};
const removeAttribute = (index: number) => {
  const attribute = product.value.attributes[index];
  if (attribute?.name && !window.confirm(`Remove the attribute “${attribute.name}”?`)) return;
  product.value.attributes = product.value.attributes.filter((_, i) => i !== index);
};
</script>

<template>
  <section class="pa-box pdb">
    <header class="pa-box__head">
      <h2 class="pa-box__title">Product data —</h2>
      <select class="pdb__type" :value="product.productType" aria-label="Product type" @change="changeType">
        <option value="simple">Simple product</option>
        <option value="variable">Variable product</option>
      </select>
      <label class="pa-check pdb__virtual" title="Not shipped: a course, a trip or another service. Invoiced as a service.">
        <input v-model="product.virtual" type="checkbox" /> Virtual
      </label>
    </header>

    <div class="pdb__layout">
      <nav class="pdb__tabs" role="tablist" aria-label="Product data">
        <button
          v-for="[id, label] in tabs"
          :key="id"
          type="button"
          role="tab"
          :aria-selected="tab === id"
          :class="{ 'is-on': tab === id, 'has-error': tabHasError(id) }"
          @click="tab = id"
        >
          {{ label }}
        </button>
      </nav>

      <div class="pdb__panel" role="tabpanel">
        <!-- General -->
        <div v-if="tab === 'general'" class="pdb__fields">
          <label class="pa-field">
            <span>Regular price ({{ currency }})</span>
            <input :value="product.regularPrice ?? ''" type="number" min="0" step="0.01" :class="{ 'pa-invalid': err('regularPrice') }" @input="product.regularPrice = toNumber($event)" />
            <span v-if="err('regularPrice')" class="pa-error">{{ err("regularPrice") }}</span>
          </label>
          <label class="pa-field">
            <span>Sale price ({{ currency }})</span>
            <input :value="product.salePrice ?? ''" type="number" min="0" step="0.01" :class="{ 'pa-invalid': err('salePrice') }" @input="product.salePrice = toNumber($event)" />
            <span v-if="err('salePrice')" class="pa-error">{{ err("salePrice") }}</span>
            <span v-else class="pa-hint">Leave empty when the product is not on sale.</span>
          </label>
          <label class="pa-field">
            <span>Tax class</span>
            <select v-model="product.taxClass">
              <option v-for="(label, value) in TAX_CLASS_LABELS" :key="value" :value="value as TaxClass">{{ label }}</option>
            </select>
            <span class="pa-hint">The VAT rate used on invoices, e.g. Reduced rate for books.</span>
          </label>
        </div>

        <!-- Inventory -->
        <div v-else-if="tab === 'inventory'" class="pdb__fields">
          <label class="pa-field">
            <span>SKU</span>
            <input v-model.trim="product.sku" type="text" :class="{ 'pa-invalid': err('sku') }" />
            <span v-if="err('sku')" class="pa-error">{{ err("sku") }}</span>
            <span v-else class="pa-hint">Stock keeping unit: a unique code for this product.</span>
          </label>
          <label v-if="!isVariable" class="pa-field">
            <span>GTIN, UPC, EAN, or ISBN</span>
            <input v-model.trim="product.globalUniqueId" type="text" inputmode="numeric" :class="{ 'pa-invalid': err('globalUniqueId') }" />
            <span v-if="err('globalUniqueId')" class="pa-error">{{ err("globalUniqueId") }}</span>
            <span v-else class="pa-hint">The product's barcode number, e.g. a book's ISBN.</span>
          </label>
          <template v-if="!isVariable">
            <label class="pa-check">
              <input v-model="product.manageStock" type="checkbox" />
              Manage stock? <span class="pa-muted">Track the stock quantity for this product</span>
            </label>
            <label v-if="product.manageStock" class="pa-field">
              <span>Stock quantity</span>
              <input :value="product.stockQuantity ?? ''" type="number" step="1" :class="{ 'pa-invalid': err('stockQuantity') }" @input="product.stockQuantity = toNumber($event)" />
              <span v-if="err('stockQuantity')" class="pa-error">{{ err("stockQuantity") }}</span>
            </label>
            <fieldset v-else class="pdb__radios">
              <legend class="pa-label">Stock status</legend>
              <label v-for="(label, value) in STOCK_STATUS_LABELS" :key="value" class="pa-check">
                <input v-model="product.stockStatus" type="radio" :value="value as StockStatus" /> {{ label }}
              </label>
            </fieldset>
          </template>
          <p v-else class="pa-hint">Stock and prices are set on each variation (Variations tab).</p>
        </div>

        <!-- Shipping -->
        <div v-else-if="tab === 'shipping'" class="pdb__fields">
          <label class="pa-field">
            <span>Weight ({{ weightUnit }})</span>
            <input :value="product.weight ?? ''" type="number" min="0" step="0.001" :class="{ 'pa-invalid': err('weight') }" @input="product.weight = toNumber($event)" />
            <span v-if="err('weight')" class="pa-error">{{ err("weight") }}</span>
          </label>
          <div class="pa-field">
            <span>Dimensions ({{ dimensionUnit }})</span>
            <div class="pdb__dimensions">
              <input :value="product.dimensions.length ?? ''" type="number" min="0" step="0.1" placeholder="Length" aria-label="Length" @input="product.dimensions.length = toNumber($event)" />
              <input :value="product.dimensions.width ?? ''" type="number" min="0" step="0.1" placeholder="Width" aria-label="Width" @input="product.dimensions.width = toNumber($event)" />
              <input :value="product.dimensions.height ?? ''" type="number" min="0" step="0.1" placeholder="Height" aria-label="Height" @input="product.dimensions.height = toNumber($event)" />
            </div>
          </div>
        </div>

        <!-- Attributes -->
        <div v-else-if="tab === 'attributes'" class="pdb__fields">
          <p v-if="err('attributes')" class="pa-error">{{ err("attributes") }}</p>
          <p v-if="!product.attributes.length" class="pa-hint">
            Attributes describe the product, e.g. Color: Red | Blue.
            <template v-if="isVariable">Tick <strong>Used for variations</strong> to sell each combination separately.</template>
          </p>
          <div v-for="(attribute, index) in product.attributes" :key="index" class="pdb__attribute">
            <div class="pdb__attribute-grid">
              <label class="pa-field">
                <span>Name</span>
                <input v-model.trim="attribute.name" type="text" placeholder="e.g. Size" :class="{ 'pa-invalid': err(`attributes.${index}.name`) }" />
                <span v-if="err(`attributes.${index}.name`)" class="pa-error">{{ err(`attributes.${index}.name`) }}</span>
              </label>
              <label class="pa-field">
                <span>Value(s)</span>
                <input :value="attribute.options.join(' | ')" type="text" placeholder="S | M | L" :class="{ 'pa-invalid': err(`attributes.${index}.options`) }" @change="setOptions(index, $event)" />
                <span v-if="err(`attributes.${index}.options`)" class="pa-error">{{ err(`attributes.${index}.options`) }}</span>
                <span v-else class="pa-hint">Separate values with “|”.</span>
              </label>
            </div>
            <div class="pdb__attribute-foot">
              <label class="pa-check"><input v-model="attribute.visible" type="checkbox" /> Visible on the product page</label>
              <label v-if="isVariable" class="pa-check"><input v-model="attribute.variation" type="checkbox" /> Used for variations</label>
              <button type="button" class="pa-link pa-link--danger" @click="removeAttribute(index)">Remove</button>
            </div>
          </div>
          <div><button type="button" class="pa-btn" @click="addAttribute">Add attribute</button></div>
        </div>

        <!-- Variations -->
        <ProductsVariations v-else-if="tab === 'variations'" v-model="product" :errors="errors" :currency="currency" :locale="locale" :weight-unit="weightUnit" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.pdb__type { width: auto; font-weight: 600; }
.pdb__virtual { margin-left: 0.75rem; font-weight: 400; }
.pdb__layout { display: grid; grid-template-columns: 10rem minmax(0, 1fr); min-height: 16rem; }
.pdb__tabs { display: grid; align-content: start; border-right: 1px solid var(--pa-line); background: var(--pa-sunken); border-bottom-left-radius: var(--pa-radius); }
.pdb__tabs button {
  position: relative;
  padding: 0.65rem 1rem;
  border: 0; border-bottom: 1px solid var(--pa-line);
  background: none; color: var(--pa-accent-text);
  font: inherit; font-size: 0.8125rem; text-align: left;
  cursor: pointer;
}
.pdb__tabs button.is-on { margin-right: -1px; background: var(--pa-surface); color: var(--pa-ink); font-weight: 600; }
.pdb__tabs button.has-error::after { content: ""; position: absolute; top: 50%; right: 0.7rem; width: 0.45rem; height: 0.45rem; margin-top: -0.22rem; border-radius: 50%; background: var(--pa-bad); }
.pdb__panel { min-width: 0; padding: 1rem 1.1rem; }
.pdb__fields { display: grid; gap: 1rem; max-width: 36rem; }
.pdb__fields:has(.pdb__attribute) { max-width: none; }
.pdb__radios { display: grid; gap: 0.45rem; margin: 0; padding: 0; border: 0; }
.pdb__dimensions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; }
.pdb__attribute { display: grid; gap: 0.7rem; padding: 0.85rem; border: 1px solid var(--pa-line); border-radius: var(--pa-radius-sm); }
.pdb__attribute-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 0.75rem; }
.pdb__attribute-foot { display: flex; flex-wrap: wrap; gap: 0.5rem 1.25rem; align-items: center; }
.pdb__attribute-foot .pa-link { margin-left: auto; }
@media (max-width: 720px) {
  .pdb__layout { grid-template-columns: minmax(0, 1fr); }
  .pdb__tabs { display: flex; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--pa-line); border-radius: 0; }
  .pdb__tabs button { border-bottom: 0; white-space: nowrap; }
  .pdb__tabs button.is-on { margin: 0; }
  .pdb__attribute-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
