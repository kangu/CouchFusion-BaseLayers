import { describe, expect, it } from "vitest";
import { replaceProductInventory } from "../app/utils/product-inventory-editor";

describe("product inventory editor state", () => {
  it("replaces the saved SKU stock document without disturbing siblings", () => {
    const current = [
      { _id: "product_inventory:sku-a", _rev: "1-a", type: "product_inventory" as const, skuId: "sku-a", available: 1, reserved: 0, updatedAt: "before" },
      { _id: "product_inventory:sku-b", _rev: "1-b", type: "product_inventory" as const, skuId: "sku-b", available: 2, reserved: 0, updatedAt: "before" },
    ];
    const saved = { ...current[0]!, _rev: "2-a", available: 9 };
    expect(replaceProductInventory(current, saved)).toEqual([saved, current[1]]);
  });
});
