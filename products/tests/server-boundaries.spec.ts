import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { productsDesignDocument } from "../utils/design-documents";

const source = (path: string): string =>
  readFileSync(resolve(process.cwd(), path), "utf8");

describe("products server boundaries", () => {
  it("does not expose schema publication services, routes, or views", () => {
    expect(
      existsSync(resolve(process.cwd(), "products/server/services/schema-service.ts")),
    ).toBe(false);
    expect(
      existsSync(resolve(process.cwd(), "products/server/api/admin/products/schema")),
    ).toBe(false);
    expect(JSON.stringify(productsDesignDocument.views)).not.toContain(
      "product_schema_version",
    );
    expect(productsDesignDocument.views).not.toHaveProperty(
      "schema_versions_by_product_type",
    );
  });

  it("keeps lifecycle terminology out of active type and catalog clients", () => {
    const activeSources = [
      "products/app/pages/admin/products/types/index.vue",
      "products/app/pages/admin/products/types/new.vue",
      "products/app/pages/admin/products/types/[id]/edit.vue",
      "products/app/pages/admin/products/new.vue",
      "products/app/stores/product-schema.ts",
      "products/server/services/catalog-service.ts",
    ].map(source).join("\n");

    for (const term of [
      "publishedVersion",
      "schemaVersion",
      "publishType",
      "loadVersion",
      "activeVersion",
    ]) {
      expect(activeSources).not.toContain(term);
    }
  });

  it("removes standalone field, fragment, and renderer authoring surfaces", () => {
    for (const path of [
      "products/app/pages/admin/products/fields.vue",
      "products/app/pages/admin/products/fragments.vue",
      "products/app/components/builder/ProductFieldEditor.vue",
      "products/app/components/builder/ProductFormFragmentEditor.vue",
      "products/app/utils/product-field-editor.ts",
      "products/app/utils/product-field-workbench.ts",
      "products/app/utils/product-form-fragment-workbench.ts",
    ]) {
      expect(existsSync(resolve(process.cwd(), path))).toBe(false);
    }

    const activeSources = [
      "products/app/utils/admin-config.ts",
      "products/app/stores/product-schema.ts",
      "products/server/utils/capabilities.ts",
      "products/nuxt.config.ts",
    ].map(source).join("\n");
    expect(activeSources).not.toContain("products:forms:manage");
    expect(activeSources).not.toContain("product-forms-manager");
    expect(activeSources).not.toContain("rendererIds");
  });

  it("normalizes Product Type mutation errors at every route boundary", () => {
    for (const path of [
      "products/server/api/admin/products/types/index.post.ts",
      "products/server/api/admin/products/types/[id].put.ts",
      "products/server/api/admin/products/types/[id].delete.ts",
    ]) {
      expect(source(path)).toContain("withCatalogErrorNormalization");
    }
  });
});
