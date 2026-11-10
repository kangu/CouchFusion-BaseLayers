<script setup lang="ts">
// The Variations tab of a variable product: generate the attribute combinations, then give
// each one its own SKU, prices, stock, weight and image.
import { computed, ref } from "vue";
import {
  STOCK_STATUS_LABELS,
  emptyVariation,
  formatMoney,
  missingVariations,
  variationLabel,
  type Product,
  type ProductErrors,
  type StockStatus,
} from "#products/utils/product";
import ProductsImageInput from "./ProductsImageInput.vue";

const product = defineModel<Product>({ required: true });
const props = defineProps<{ errors: ProductErrors; currency: string; locale: string; weightUnit: string }>();

const open = ref<Set<string>>(new Set());
const message = ref("");
const variationAttributes = computed(() => product.value.attributes.filter((attribute) => attribute.variation && attribute.name));

const err = (index: number, field: string) => props.errors[`variations.${index}.${field}`];
const hasError = (index: number) => Object.keys(props.errors).some((key) => key.startsWith(`variations.${index}.`));
const isOpen = (id: string, index: number) => open.value.has(id) || hasError(index);
const toggle = (id: string) => {
  const next = new Set(open.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  open.value = next;
};

const generate = () => {
  const added = missingVariations(product.value.attributes, product.value.variations);
  product.value.variations = [...product.value.variations, ...added];
  message.value = added.length
    ? `${added.length} variation${added.length === 1 ? "" : "s"} added.`
    : "Every combination already has a variation.";
};

const addManually = () => {
  const first = Object.fromEntries(variationAttributes.value.map((attribute) => [attribute.name, attribute.options[0] ?? ""]));
  const variation = emptyVariation(first);
  product.value.variations = [...product.value.variations, variation];
  toggle(variation.id);
};

const remove = (index: number) => {
  const variation = product.value.variations[index];
  if (!variation || !window.confirm(`Remove the variation “${variationLabel(variation)}”?`)) return;
  product.value.variations = product.value.variations.filter((_, i) => i !== index);
};

const setAllPrices = () => {
  const answer = window.prompt(`Regular price for every variation (${props.currency})`);
  if (answer === null || !answer.trim()) return;
  const price = Number(answer.replace(",", "."));
  if (!Number.isFinite(price) || price < 0) return;
  for (const variation of product.value.variations) variation.regularPrice = price;
};

const toNumber = (event: Event) => {
  const value = (event.target as HTMLInputElement).value;
  return value === "" ? null : Number(value);
};

const summary = (index: number) => {
  const variation = product.value.variations[index]!;
  const price = variation.salePrice ?? variation.regularPrice;
  const stock = variation.manageStock ? `${variation.stockQuantity ?? 0} in stock` : STOCK_STATUS_LABELS[variation.stockStatus];
  return `${formatMoney(price, props.currency, props.locale)} · ${stock}${variation.enabled ? "" : " · disabled"}`;
};
</script>

<template>
  <div class="pv">
    <p v-if="!variationAttributes.length" class="pa-hint">
      First add attributes on the <strong>Attributes</strong> tab and tick <strong>Used for variations</strong>.
    </p>
    <template v-else>
      <div class="pv__tools">
        <button type="button" class="pa-btn" @click="generate">Generate variations</button>
        <button type="button" class="pa-btn" @click="addManually">Add manually</button>
        <button v-if="product.variations.length" type="button" class="pa-link" @click="setAllPrices">Set regular price for all</button>
        <span v-if="message" class="pa-muted" role="status">{{ message }}</span>
      </div>
      <p v-if="!product.variations.length" class="pa-hint">
        No variations yet. <strong>Generate variations</strong> creates one for every combination of the values.
      </p>
    </template>

    <div v-for="(variation, index) in product.variations" :key="variation.id" class="pv__item" :class="{ 'is-invalid': hasError(index) }">
      <div class="pv__head">
        <span class="pv__number">#{{ index + 1 }}</span>
        <select
          v-for="attribute in variationAttributes"
          :key="attribute.name"
          v-model="variation.attributes[attribute.name]"
          :aria-label="attribute.name"
          :class="{ 'pa-invalid': err(index, 'attributes') }"
        >
          <option value="" disabled>{{ attribute.name }}…</option>
          <option v-for="option in attribute.options" :key="option" :value="option">{{ option }}</option>
        </select>
        <span class="pv__summary pa-muted">{{ summary(index) }}</span>
        <span class="pv__actions">
          <button type="button" class="pa-link" :aria-expanded="isOpen(variation.id, index)" @click="toggle(variation.id)">
            {{ isOpen(variation.id, index) ? "Close" : "Edit" }}
          </button>
          <button type="button" class="pa-link pa-link--danger" @click="remove(index)">Remove</button>
        </span>
      </div>
      <p v-if="err(index, 'attributes')" class="pa-error pv__head-error">{{ err(index, "attributes") }}</p>

      <div v-if="isOpen(variation.id, index)" class="pv__body">
        <div class="pv__image">
          <ProductsImageInput v-model="variation.image" compact set-label="Add image" />
        </div>
        <div class="pv__fields">
          <div class="pv__checks">
            <label class="pa-check"><input v-model="variation.enabled" type="checkbox" /> Enabled</label>
            <label class="pa-check"><input v-model="variation.manageStock" type="checkbox" /> Manage stock?</label>
          </div>
          <div class="pa-row">
            <label class="pa-field">
              <span>SKU</span>
              <input v-model.trim="variation.sku" type="text" :class="{ 'pa-invalid': err(index, 'sku') }" />
              <span v-if="err(index, 'sku')" class="pa-error">{{ err(index, "sku") }}</span>
            </label>
            <label class="pa-field">
              <span>Regular price ({{ currency }})</span>
              <input :value="variation.regularPrice ?? ''" type="number" min="0" step="0.01" :class="{ 'pa-invalid': err(index, 'regularPrice') }" @input="variation.regularPrice = toNumber($event)" />
              <span v-if="err(index, 'regularPrice')" class="pa-error">{{ err(index, "regularPrice") }}</span>
            </label>
            <label class="pa-field">
              <span>Sale price ({{ currency }})</span>
              <input :value="variation.salePrice ?? ''" type="number" min="0" step="0.01" :class="{ 'pa-invalid': err(index, 'salePrice') }" @input="variation.salePrice = toNumber($event)" />
              <span v-if="err(index, 'salePrice')" class="pa-error">{{ err(index, "salePrice") }}</span>
            </label>
          </div>
          <div class="pa-row">
            <label v-if="variation.manageStock" class="pa-field">
              <span>Stock quantity</span>
              <input :value="variation.stockQuantity ?? ''" type="number" step="1" :class="{ 'pa-invalid': err(index, 'stockQuantity') }" @input="variation.stockQuantity = toNumber($event)" />
              <span v-if="err(index, 'stockQuantity')" class="pa-error">{{ err(index, "stockQuantity") }}</span>
            </label>
            <label v-else class="pa-field">
              <span>Stock status</span>
              <select v-model="variation.stockStatus">
                <option v-for="(label, value) in STOCK_STATUS_LABELS" :key="value" :value="value as StockStatus">{{ label }}</option>
              </select>
            </label>
            <label class="pa-field">
              <span>Weight ({{ weightUnit }})</span>
              <input :value="variation.weight ?? ''" type="number" min="0" step="0.001" placeholder="Same as parent" @input="variation.weight = toNumber($event)" />
            </label>
          </div>
          <label class="pa-field">
            <span>Description</span>
            <textarea v-model="variation.description" rows="2" />
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pv { display: grid; gap: 0.75rem; }
.pv__tools { display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: center; }
.pv__item { border: 1px solid var(--pa-line); border-radius: var(--pa-radius-sm); background: var(--pa-surface); }
.pv__item.is-invalid { border-color: var(--pa-bad); }
.pv__head { display: flex; flex-wrap: wrap; gap: 0.5rem 0.75rem; align-items: center; padding: 0.6rem 0.75rem; }
.pv__head select { width: auto; min-width: 5.5rem; }
.pv__head-error { padding: 0 0.75rem 0.6rem; }
.pv__number { color: var(--pa-muted); font-family: var(--aw-font-mono, ui-monospace, monospace); font-size: 0.75rem; }
.pv__summary { flex: 1 1 6rem; font-size: 0.8125rem; }
.pv__actions { display: flex; gap: 0.75rem; white-space: nowrap; }
.pv__body { display: grid; grid-template-columns: 8rem minmax(0, 1fr); gap: 1rem; padding: 0.9rem 0.75rem; border-top: 1px solid var(--pa-line); background: var(--pa-sunken); }
.pv__fields { display: grid; gap: 0.8rem; }
.pv__checks { display: flex; flex-wrap: wrap; gap: 1.25rem; }
@media (max-width: 640px) { .pv__body { grid-template-columns: minmax(0, 1fr); } }
</style>
