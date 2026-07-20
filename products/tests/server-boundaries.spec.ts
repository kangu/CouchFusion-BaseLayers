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
      "products/app/pages/admin/products/types.vue",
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
});
