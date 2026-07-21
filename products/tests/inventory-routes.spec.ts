import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("inventory route contracts", () => {
  it("exports capability-protected stock and reconciliation handlers", async () => {
    const modules = await Promise.all([
      import("../server/api/admin/products/inventory/[skuId].put"),
      import("../server/api/admin/products/inventory/reconcile.post"),
    ]);

    expect(modules.every((module) => typeof module.default === "function")).toBe(
      true,
    );
  });

  it("normalizes standalone SKU POST validation through the shared catalog error contract", () => {
    const source = readFileSync(resolve(process.cwd(), "products/server/api/admin/products/[id]/skus/index.post.ts"), "utf8");
    expect(source).toContain("withCatalogErrorNormalization");
    expect(source).toContain("saveProductSku");
  });

  it("keeps the embedded stock editor admin-only while inventory writes use capability authorization", () => {
    const page = readFileSync(resolve(process.cwd(), "products/app/pages/admin/products/[id].vue"), "utf8");
    const route = readFileSync(resolve(process.cwd(), "products/server/api/admin/products/inventory/[skuId].put.ts"), "utf8");
    expect(page).toContain('authAllowedRoles: ["admin"]');
    expect(page).not.toContain("stock-manager");
    expect(route).toContain('products:inventory:edit');
  });
});
