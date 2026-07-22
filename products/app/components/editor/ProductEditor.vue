<script setup lang="ts">
import { computed } from "vue";
import type { ProductCategoryNode } from "../../utils/category-tree";
import type { ProductTypeDocument } from "../../types/schema";
import type { ProductInventoryDocument } from "../../types/products";
import type { SaveProductInput } from "../../../server/services/catalog-service";
import ProductCategoryPicker from "./ProductCategoryPicker.vue";
import ProductDynamicField from "./ProductDynamicField.vue";
import ProductSkuEditor from "./ProductSkuEditor.vue";
import ProductInventoryEditor from "./ProductInventoryEditor.vue";

const props = withDefaults(
  defineProps<{
    modelValue: SaveProductInput;
    productType: ProductTypeDocument;
    categories?: ProductCategoryNode[];
    issues?: Array<{ fieldId: string; message: string }>;
    disabled?: boolean;
    inventory?: ProductInventoryDocument[];
  }>(),
  { categories: () => [], issues: () => [], inventory: () => [], disabled: false },
);

const emit = defineEmits<{
  (event: "update:modelValue", value: SaveProductInput): void;
  (event: "save-inventory", value: { skuId: string; available: number; expectedRevision?: string }): void;
}>();

const update = (patch: Partial<SaveProductInput>) =>
  emit("update:modelValue", { ...props.modelValue, ...patch });

const issueByField = computed(() =>
  Object.fromEntries(props.issues.map((issue) => [issue.fieldId, issue.message])),
);

const updateDynamicValue = (fieldId: string, value: unknown) =>
  update({ values: { ...props.modelValue.values, [fieldId]: value } });

const skuPlacements = computed(() =>
  props.productType.resolvedLayout.categories.flatMap((category) =>
    category.sections.flatMap((section) =>
      section.placements.filter((placement) => placement.visible && placement.scope === "sku"),
    ),
  ),
);

const updateSimpleSkuValue = (fieldId: string, value: unknown) => {
  if (!props.modelValue.simpleSku) return;
  update({
    simpleSku: {
      ...props.modelValue.simpleSku,
      values: { ...props.modelValue.simpleSku.values, [fieldId]: value },
    },
  });
};
const simpleInventory = computed(() =>
  props.inventory.find((document) => document.skuId === `product_sku:${props.modelValue.id}:default`),
);
</script>

<template>
  <form class="pe-editor pa-stack" @submit.prevent>
    <header class="pe-editor__masthead">
      <div>
        <p class="pe-editor__kicker">Catalog studio / {{ productType.id }}</p>
        <h1>{{ modelValue.name || 'Untitled product' }}</h1>
      </div>
      <span class="pe-mode-stamp">{{ productType.commerceMode }}</span>
    </header>

    <div class="pe-editor__grid">
      <main class="pe-editor__main">
        <section class="pe-card pa-card pe-identity">
          <div class="pe-section-number">01</div>
          <div class="pe-section-body">
            <p class="pe-eyebrow">Identity</p>
            <div class="pe-two-column">
              <label><span>Name</span><input :value="modelValue.name" :disabled="disabled" @input="update({ name: ($event.target as HTMLInputElement).value })" /></label>
              <label><span>Slug</span><input :value="modelValue.slug" :disabled="disabled" @input="update({ slug: ($event.target as HTMLInputElement).value })" /></label>
            </div>
          </div>
        </section>

        <section
          v-for="(category, categoryIndex) in productType.resolvedLayout.categories"
          :key="category.id"
          class="pe-card pa-card pe-schema-category"
        >
          <div class="pe-section-number">{{ String(categoryIndex + 2).padStart(2, '0') }}</div>
          <div class="pe-section-body">
            <p class="pe-eyebrow">Form category</p>
            <h2>{{ category.title }}</h2>
            <p v-if="category.description" class="pe-description">{{ category.description }}</p>
            <section v-for="section in category.sections" :key="section.id" class="pe-form-section">
              <header><h3>{{ section.title }}</h3><p>{{ section.description }}</p></header>
              <div class="pe-fields-grid">
                <ProductDynamicField
                  v-for="placement in section.placements.filter(item => item.visible && item.scope === 'product')"
                  :key="placement.id"
                  :class="`pe-width-${placement.width}`"
                  :model-value="modelValue.values[placement.fieldId]"
                  :definition="productType.definitions[placement.fieldId]!"
                  :disabled="disabled"
                  :issue="issueByField[placement.fieldId]"
                  @update:model-value="updateDynamicValue(placement.fieldId, $event)"
                />
              </div>
            </section>
          </div>
        </section>

        <section v-if="productType.commerceMode === 'simple'" class="pe-card pa-card" data-testid="simple-sku-fields">
          <div class="pe-section-number">SKU</div>
          <div class="pe-section-body">
            <p class="pe-eyebrow">Managed sellable unit</p>
            <h2>Price &amp; stock identity</h2>
            <div v-if="modelValue.simpleSku" class="pe-sku-grid">
              <label><span>SKU name</span><input data-testid="simple-sku-name" :value="modelValue.simpleSku.name" :disabled="disabled" @input="update({ simpleSku: { ...modelValue.simpleSku!, name: ($event.target as HTMLInputElement).value } })" /></label>
              <label><span>SKU code</span><input :value="modelValue.simpleSku.code" :disabled="disabled" @input="update({ simpleSku: { ...modelValue.simpleSku!, code: ($event.target as HTMLInputElement).value } })" /></label>
              <label><span>Price</span><input type="number" :value="modelValue.simpleSku.price" :disabled="disabled" @input="update({ simpleSku: { ...modelValue.simpleSku!, price: Number(($event.target as HTMLInputElement).value) } })" /></label>
              <label><span>Currency</span><input :value="modelValue.simpleSku.currency" maxlength="3" :disabled="disabled" @input="update({ simpleSku: { ...modelValue.simpleSku!, currency: ($event.target as HTMLInputElement).value } })" /></label>
              <label><span>Sellable status</span><select data-testid="simple-sku-status" :value="modelValue.simpleSku.status" :disabled="disabled" @change="update({ simpleSku: { ...modelValue.simpleSku!, status: ($event.target as HTMLSelectElement).value as SaveProductInput['status'] } })"><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
            </div>
            <div v-if="modelValue.simpleSku && skuPlacements.length" class="pe-fields-grid pe-sku-dynamic-fields">
              <ProductDynamicField
                v-for="placement in skuPlacements"
                :key="placement.id"
                :class="`pe-width-${placement.width}`"
                :model-value="modelValue.simpleSku.values[placement.fieldId]"
                :definition="{ ...productType.definitions[placement.fieldId]!, ...(placement.required === undefined ? {} : { required: placement.required }), ...(placement.helpText === undefined ? {} : { helpText: placement.helpText }) }"
                :disabled="disabled"
                :issue="issueByField[placement.fieldId]"
                @update:model-value="updateSimpleSkuValue(placement.fieldId, $event)"
              />
            </div>
            <ProductInventoryEditor v-if="simpleInventory" :inventory="simpleInventory" :disabled="disabled" @save="emit('save-inventory', $event)" />
          </div>
        </section>

        <ProductSkuEditor
          v-else
          :model-value="modelValue.skus"
          :product-type="productType"
          :issues="issues"
          :product-id="modelValue.id"
          :inventory="inventory"
          :disabled="disabled"
          @update:model-value="update({ skus: $event })"
          @save-inventory="emit('save-inventory', $event)"
        />
      </main>

      <aside class="pe-editor__rail">
        <section class="pe-rail-card pa-card">
          <p class="pe-eyebrow">Catalog state</p>
          <label><span>Status</span><select :value="modelValue.status" :disabled="disabled" @change="update({ status: ($event.target as HTMLSelectElement).value as SaveProductInput['status'] })"><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
        </section>
        <section class="pe-rail-card pa-card">
          <ProductCategoryPicker :model-value="modelValue.categoryIds" :categories="categories" :disabled="disabled" @update:model-value="update({ categoryIds: $event })" />
        </section>
      </aside>
    </div>
  </form>
</template>

<style scoped>
.pe-editor { color: var(--pa-text); }
.pe-editor__masthead { display: flex; align-items: center; justify-content: space-between; gap: 1.5rem; padding: 0.25rem 0; }
.pe-editor__masthead h1 { margin: 0.2rem 0 0; font-size: clamp(1.6rem, 3vw, 2.25rem); font-weight: 750; letter-spacing: -0.03em; line-height: 1.15; }
.pe-editor__kicker, .pe-eyebrow { margin: 0; color: var(--pa-accent); font-size: 0.75rem; font-weight: 700; }
.pe-mode-stamp { display: inline-flex; min-height: 1.75rem; align-items: center; padding: 0.25rem 0.65rem; border-radius: 999px; background: var(--pa-accent-soft); color: var(--pa-accent-hover); font-size: 0.75rem; font-weight: 700; }
.pe-editor__grid { display: grid; grid-template-columns: minmax(0, 1fr) 18rem; gap: 1.25rem; }
.pe-editor__main { display: grid; gap: 1rem; }
.pe-card { display: grid; grid-template-columns: minmax(0, 1fr); padding: 0; overflow: hidden; }
.pe-section-number { display: none; }
.pe-section-body { min-width: 0; padding: clamp(1rem, 2vw, 1.5rem); }
.pe-section-body h2 { margin: 0.25rem 0; font-size: 1.25rem; font-weight: 750; }
.pe-description, .pe-form-section header p { color: var(--pa-text-muted); font-size: 0.875rem; }
.pe-two-column, .pe-three-column, .pe-sku-grid, .pe-fields-grid { display: grid; gap: 1rem; margin-top: 1rem; }
.pe-two-column { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pe-three-column { grid-template-columns: 1.4fr 0.7fr 0.55fr; }
.pe-sku-grid { grid-template-columns: 1.4fr 1fr 0.7fr 0.55fr 0.8fr; }
.pe-fields-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.pe-width-full { grid-column: span 6; }
.pe-width-half { grid-column: span 3; }
.pe-width-third { grid-column: span 2; }
.pe-editor label { display: grid; gap: 0.4rem; }
.pe-editor label > span { color: var(--pa-text); font-size: 0.82rem; font-weight: 650; }
.pe-form-section { margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--pa-border); }
.pe-form-section h3 { margin: 0; font-size: 1rem; font-weight: 750; }
.pe-editor__rail { display: grid; position: sticky; top: 1rem; align-content: start; gap: 1rem; height: max-content; }
.pe-rail-card { padding: 1rem; box-shadow: none; }
@media(max-width:900px) { .pe-editor__grid { grid-template-columns: minmax(0, 1fr); } .pe-editor__rail { position: static; grid-row: 1; } .pe-two-column, .pe-three-column, .pe-sku-grid { grid-template-columns: minmax(0, 1fr); } }
@media(max-width:620px) { .pe-editor__masthead { align-items: flex-start; flex-direction: column; } .pe-fields-grid { grid-template-columns: minmax(0, 1fr); } .pe-width-full, .pe-width-half, .pe-width-third { grid-column: auto; } }
</style>
