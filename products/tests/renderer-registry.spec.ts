import { defineComponent } from "vue";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearProductRenderers,
  registerBundledProductRenderers,
  registerProductRenderer,
  resolveProductRenderer,
} from "../app/composables/useProductRendererRegistry";

describe("product renderer registry", () => {
  beforeEach(() => {
    clearProductRenderers();
    registerBundledProductRenderers();
  });

  it("resolves bundled and app-registered renderers by stable id", () => {
    const dimensionField = defineComponent({ name: "DimensionField" });

    registerProductRenderer("app:dimension", dimensionField);

    expect(resolveProductRenderer("core:text")).toBeTruthy();
    expect(resolveProductRenderer("app:dimension")).toBe(dimensionField);
    expect(() => resolveProductRenderer("missing")).toThrow(
      "Renderer missing is not registered",
    );
  });

  it("does not allow apps to replace bundled renderer ids", () => {
    const replacement = defineComponent({ name: "Replacement" });

    expect(() => registerProductRenderer("core:text", replacement)).toThrow(
      "Renderer core:text is already registered",
    );
  });
});
