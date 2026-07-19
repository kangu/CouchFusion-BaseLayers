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
import { bundledProductRendererIds } from "../utils/renderer-ids";

const renderers = new Map<string, Component>();

const bundledComponents: Component[] = [
  ProductTextField,
  ProductTextareaField,
  ProductNumberField,
  ProductBooleanField,
  ProductSelectField,
  ProductMultiselectField,
  ProductMoneyField,
  ProductImageField,
  ProductSkuCodeField,
];

const bundledRenderers: Array<[string, Component]> =
  bundledProductRendererIds.map((id, index) => [id, bundledComponents[index]!]);

export const registerProductRenderer = (
  id: string,
  component: Component,
): void => {
  const normalizedId = id.trim();
  if (!normalizedId) {
    throw new Error("Renderer id is required");
  }
  if (renderers.has(normalizedId)) {
    throw new Error(`Renderer ${normalizedId} is already registered`);
  }
  renderers.set(normalizedId, component);
};

export const registerBundledProductRenderers = (): void => {
  for (const [id, component] of bundledRenderers) {
    if (!renderers.has(id)) {
      renderers.set(id, component);
    }
  }
};

export const resolveProductRenderer = (id: string): Component => {
  const renderer = renderers.get(id);
  if (!renderer) {
    throw new Error(`Renderer ${id} is not registered`);
  }
  return renderer;
};

export const listProductRendererIds = (): string[] =>
  Array.from(renderers.keys()).sort();

export const clearProductRenderers = (): void => {
  renderers.clear();
};

registerBundledProductRenderers();

export const useProductRendererRegistry = () => ({
  listProductRendererIds,
  registerProductRenderer,
  resolveProductRenderer,
});
