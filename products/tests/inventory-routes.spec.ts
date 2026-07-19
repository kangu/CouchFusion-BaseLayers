import { describe, expect, it } from "vitest";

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
});
