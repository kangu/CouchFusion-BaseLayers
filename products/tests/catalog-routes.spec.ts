import { describe, expect, it } from "vitest";

const routeModules = [
  () => import("../server/api/products/index.get"),
  () => import("../server/api/products/[slug].get"),
  () => import("../server/api/admin/products/index.get"),
  () => import("../server/api/admin/products/index.post"),
  () => import("../server/api/admin/products/[id].get"),
  () => import("../server/api/admin/products/[id].put"),
  () => import("../server/api/admin/products/[id].delete"),
  () => import("../server/api/admin/products/[id]/skus/index.post"),
  () => import("../server/api/admin/products/[id]/skus/[skuId].put"),
];

describe("catalog route contracts", () => {
  it("exports every canonical public and protected handler", async () => {
    const modules = await Promise.all(routeModules.map((load) => load()));

    expect(modules.every((module) => typeof module.default === "function")).toBe(
      true,
    );
  });
});
