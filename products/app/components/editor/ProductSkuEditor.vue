<script setup lang="ts">
import { computed } from "vue";
import type { ProductSkuInput } from "../../utils/commerce-documents";
import type { ProductTypeDocument } from "../../types/schema";
import type { ProductInventoryDocument } from "../../types/products";
import ProductDynamicField from "./ProductDynamicField.vue";
import ProductInventoryEditor from "./ProductInventoryEditor.vue";

const props = defineProps<{
  modelValue: ProductSkuInput[];
  productType: ProductTypeDocument;
  productId: string;
  inventory?: ProductInventoryDocument[];
  issues?: Array<{ fieldId: string; message: string }>;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: ProductSkuInput[]): void;
  (event: "save-inventory", value: { skuId: string; available: number; expectedRevision?: string }): void;
}>();

const updateSku = (index: number, patch: Partial<ProductSkuInput>) => {
  emit(
    "update:modelValue",
    props.modelValue.map((sku, skuIndex) =>
      skuIndex === index ? { ...sku, ...patch } : sku,
    ),
  );
};

const addSku = () => {
  const nextIndex = props.modelValue.length + 1;
  emit("update:modelValue", [
    ...props.modelValue,
    {
      id: `variant-${crypto.randomUUID()}`,
      code: "",
      name: `Variant ${nextIndex}`,
      status: "draft",
      price: 0,
      currency: "RON",
      isDefault: props.modelValue.length === 0,
      values: {},
    },
  ]);
};

const removeSku = (index: number) => {
  emit("update:modelValue", props.modelValue.filter((_, skuIndex) => skuIndex !== index));
};

const skuPlacements = computed(() =>
  props.productType.resolvedLayout.categories.flatMap((category) =>
    category.sections.flatMap((section) =>
      section.placements.filter((placement) => placement.visible && placement.scope === "sku"),
    ),
  ),
);

const issueByField = computed(() =>
  Object.fromEntries((props.issues ?? []).map((issue) => [issue.fieldId, issue.message])),
);

const updateSkuValue = (index: number, fieldId: string, value: unknown) => {
  const sku = props.modelValue[index];
  if (!sku) return;
  updateSku(index, { values: { ...sku.values, [fieldId]: value } });
};
</script>

<template>
  <section class="pe-sku-editor pa-card" data-testid="variant-sku-editor">
    <header class="pe-sku-editor__header">
      <div>
        <p class="pe-eyebrow">Variant matrix</p>
        <h3>Explicit SKUs</h3>
      </div>
      <button type="button" :disabled="disabled" data-testid="add-sku" @click="addSku">
        Add SKU
      </button>
    </header>
    <div class="pe-sku-table" role="table" aria-label="Product variants">
      <article v-for="(sku, index) in modelValue" :key="sku.id ?? index" class="pe-sku-row" role="row">
        <span class="pe-sku-index">
          {{ String(index + 1).padStart(2, '0') }}
          <code>{{ sku.code || 'UNSET' }}</code>
        </span>
        <label><span>Name</span><input :value="sku.name" :disabled="disabled" @input="updateSku(index, { name: ($event.target as HTMLInputElement).value })" /></label>
        <label><span>Code</span><input :value="sku.code" :disabled="disabled" @input="updateSku(index, { code: ($event.target as HTMLInputElement).value })" /></label>
        <label><span>Price</span><input type="number" :value="sku.price" :disabled="disabled" @input="updateSku(index, { price: Number(($event.target as HTMLInputElement).value) })" /></label>
        <label><span>Currency</span><input :value="sku.currency" maxlength="3" :disabled="disabled" @input="updateSku(index, { currency: ($event.target as HTMLInputElement).value })" /></label>
        <label><span>Status</span><select data-testid="variant-sku-status" :value="sku.status" :disabled="disabled" @change="updateSku(index, { status: ($event.target as HTMLSelectElement).value as ProductSkuInput['status'] })"><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
        <button class="pe-remove" type="button" :disabled="disabled" :aria-label="`Remove ${sku.name}`" @click="removeSku(index)">×</button>
        <div v-if="skuPlacements.length" class="pe-sku-dynamic">
          <ProductDynamicField
            v-for="placement in skuPlacements"
            :key="placement.id"
            :model-value="sku.values[placement.fieldId]"
            :definition="{ ...productType.definitions[placement.fieldId]!, ...(placement.required === undefined ? {} : { required: placement.required }), ...(placement.helpText === undefined ? {} : { helpText: placement.helpText }) }"
            :disabled="disabled"
            :issue="issueByField[placement.fieldId]"
            @update:model-value="updateSkuValue(index, placement.fieldId, $event)"
          />
        </div>
        <ProductInventoryEditor
          v-if="inventory?.find(item => item.skuId === `product_sku:${productId}:${sku.id}`)"
          class="pe-sku-stock"
          :inventory="inventory.find(item => item.skuId === `product_sku:${productId}:${sku.id}`)!"
          :disabled="disabled"
          @save="emit('save-inventory', $event)"
        />
      </article>
      <p v-if="!modelValue.length" class="pe-empty">No variants yet. Add the first sellable SKU.</p>
    </div>
  </section>
</template>

<style scoped>
.pe-sku-editor { padding: 0; overflow: hidden; }
.pe-sku-editor__header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 1rem 1.25rem; border-bottom: 1px solid var(--pa-border); }
.pe-sku-editor__header h3 { margin: 0.15rem 0 0; color: var(--pa-text); font-size: 1.15rem; font-weight: 750; }
.pe-eyebrow { margin: 0; color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.pe-sku-editor button { min-height: 2.75rem; border: 1px solid var(--pa-accent); border-radius: var(--pa-radius-sm); background: var(--pa-accent); padding: 0.6rem 0.85rem; color: #fff; font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
.pe-sku-table { display: grid; }
.pe-sku-row { display: grid; grid-template-columns: 2.5rem 1.3fr 1.2fr 0.7fr 0.55fr 0.7fr 2.75rem; gap: 0.75rem; align-items: end; padding: 1rem 1.25rem; border-bottom: 1px solid var(--pa-border); }
.pe-sku-dynamic { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .75rem; padding-top: .5rem; }
.pe-sku-stock { grid-column: 2 / -1; }
.pe-sku-row label { display: grid; gap: .35rem; }
.pe-sku-row label span { color: var(--pa-text); font-size: 0.75rem; font-weight: 650; }
.pe-sku-index { align-self: center; color: var(--pa-text-muted); font-size: 0.75rem; font-weight: 700; }
.pe-sku-index code { display: block; width: 2.2rem; margin-top: 0.35rem; overflow: hidden; color: var(--pa-accent); font-size: 0.6rem; font-weight: 700; text-overflow: ellipsis; }
.pe-remove { align-self: center; border-color: transparent !important; background: transparent !important; color: #9b3c21 !important; font-size: 1.25rem !important; }
.pe-empty { margin: 0; padding: 2rem; color: var(--pa-text-muted); text-align: center; }
@media (max-width: 900px) { .pe-sku-row { grid-template-columns: 2rem repeat(2, minmax(0, 1fr)); } .pe-sku-dynamic, .pe-sku-stock { grid-column: 1 / -1; } }
@media (max-width: 620px) { .pe-sku-editor__header { align-items: stretch; flex-direction: column; } .pe-sku-row { grid-template-columns: minmax(0, 1fr); } .pe-sku-row > * { grid-column: 1; } }
</style>
