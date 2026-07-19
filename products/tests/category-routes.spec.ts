import { describe, expect, it } from "vitest";

const routeModules = [
  () => import("../server/api/products/categories/index.get"),
  () => import("../server/api/products/categories/[slug].get"),
  () => import("../server/api/admin/products/categories/index.get"),
  () => import("../server/api/admin/products/categories/index.post"),
  () => import("../server/api/admin/products/categories/[id].put"),
  () => import("../server/api/admin/products/categories/[id].delete"),
];

describe("category route contracts", () => {
  it("exports public and capability-protected management handlers", async () => {
    const modules = await Promise.all(routeModules.map((load) => load()));
    expect(modules.every((module) => typeof module.default === "function")).toBe(
      true,
    );
  });
});
