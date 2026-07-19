import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const routeFiles = [
  "orders/server/api/store/products/index.get.ts",
  "orders/server/api/store/products/[slug].get.ts",
  "orders/server/api/orders/products/index.get.ts",
  "orders/server/api/orders/products/index.post.ts",
  "orders/server/api/orders/products/[id].put.ts",
  "orders/server/api/orders/products/[id].delete.ts",
];

describe("legacy product compatibility routes", () => {
  it("delegate to the typed products client without orders-database persistence", () => {
    for (const file of routeFiles) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(source).toContain("getOrdersProductsClient");
      expect(source).toContain("setProductsCompatibilityHeaders");
      expect(source).not.toContain("listProductDocuments");
      expect(source).not.toContain("getDocument");
      expect(source).not.toContain("putDocument");
    }
  });

  it("reserves products-layer inventory before persisting a checkout", () => {
    const source = readFileSync(
      resolve(process.cwd(), "orders/server/api/orders/cash-on-delivery.post.ts"),
      "utf8",
    );
    expect(source).toContain("getOrdersProductsClient");
    expect(source).toContain("reserveStock");
    expect(source).toContain("associateStockReservation");
    expect(source).toContain("commitStockReservation");
    expect(source).toContain("releaseStockReservation");
    expect(source).toContain("idempotency-key");
    expect(source).toContain("inventoryReservationId");
    expect(source).not.toContain("listProductDocuments");
    expect(source).not.toContain("updatedProducts");
  });

  it("removes orders-owned product storage and redirects the old admin page", () => {
    const design = readFileSync(
      resolve(process.cwd(), "orders/utils/design-documents.ts"),
      "utf8",
    );
    const config = readFileSync(
      resolve(process.cwd(), "orders/nuxt.config.ts"),
      "utf8",
    );
    const page = readFileSync(
      resolve(process.cwd(), "orders/app/pages/admin/orders/products.vue"),
      "utf8",
    );
    expect(design).not.toContain("products_by_");
    expect(config).toContain("'../products'");
    expect(config).not.toContain("/admin/orders/products");
    expect(page).toContain("/admin/products");
  });
});
