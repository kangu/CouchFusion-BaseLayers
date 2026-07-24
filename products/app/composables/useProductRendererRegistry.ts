import type { Component } from "vue";
import ProductBooleanField from "../components/fields/ProductBooleanField.vue";
import ProductImageField from "../components/fields/ProductImageField.vue";
import ProductMoneyField from "../components/fields/ProductMoneyField.vue";
import ProductMultiselectField from "../components/fields/ProductMultiselectField.vue";
import ProductNumberField from "../components/fields/ProductNumberField.vue";
import ProductSelectField from "../components/fields/ProductSelectField.vue";
import ProductSkuCodeField from "../components/fields/ProductSkuCodeField.vue";
import ProductTextField from "../components/fields/ProductTextField.vue";
import ProductTextareaField from "../components/fields/ProductTextareaField.vue";
import type { ProductCoreFieldType } from "../types/schema";

const coreFieldRenderers: Record<ProductCoreFieldType, Component> = {
  text: ProductTextField,
  textarea: ProductTextareaField,
  number: ProductNumberField,
  boolean: ProductBooleanField,
  select: ProductSelectField,
  multiselect: ProductMultiselectField,
  money: ProductMoneyField,
  image: ProductImageField,
  sku: ProductSkuCodeField,
};

export const resolveProductCoreFieldRenderer = (
  fieldType: ProductCoreFieldType,
): Component => coreFieldRenderers[fieldType];
