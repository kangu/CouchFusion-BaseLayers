import { describe, expect, it } from "vitest";
import { resolveProductCoreFieldRenderer } from "../app/composables/useProductRendererRegistry";
import type { ProductCoreFieldType } from "../app/types/schema";

describe("core Product field renderers", () => {
  it("resolves all nine bundled field types", () => {
    const fieldTypes: ProductCoreFieldType[] = [
      "text",
      "textarea",
      "number",
      "boolean",
      "select",
      "multiselect",
      "money",
      "image",
      "sku",
    ];
    for (const fieldType of fieldTypes) {
      expect(resolveProductCoreFieldRenderer(fieldType)).toBeTruthy();
    }
  });

  it("does not expose a custom renderer registration API", async () => {
    const registry = await import(
      "../app/composables/useProductRendererRegistry"
    );
    expect(registry).not.toHaveProperty("registerProductRenderer");
    expect(registry).not.toHaveProperty("listProductRendererIds");
    expect(registry).not.toHaveProperty("clearProductRenderers");
  });
});
