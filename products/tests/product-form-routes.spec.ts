import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const routeModules = [
  () => import("../server/api/admin/products/renderers/index.get"),
  () => import("../server/api/admin/products/fields/index.get"),
  () => import("../server/api/admin/products/fields/index.post"),
  () => import("../server/api/admin/products/fields/[id].put"),
  () => import("../server/api/admin/products/fragments/index.get"),
  () => import("../server/api/admin/products/fragments/index.post"),
  () => import("../server/api/admin/products/fragments/[id].put"),
  () => import("../server/api/admin/products/fragments/[id].delete"),
  () => import("../server/api/admin/products/types/index.get"),
  () => import("../server/api/admin/products/types/index.post"),
  () => import("../server/api/admin/products/types/[id].put"),
  () => import("../server/api/admin/products/types/[id].delete"),
];

describe("product form authoring routes", () => {
  it("exports canonical field, fragment, and type handlers", async () => {
    const modules = await Promise.all(routeModules.map((load) => load()));
    expect(modules.every((module) => typeof module.default === "function"))
      .toBe(true);
  });

  it("uses form and type capabilities instead of schema lifecycle roles", () => {
    const source = [
      "renderers/index.get.ts",
      "fields/index.get.ts",
      "fields/index.post.ts",
      "fields/[id].put.ts",
      "fragments/index.get.ts",
      "fragments/index.post.ts",
      "fragments/[id].put.ts",
      "fragments/[id].delete.ts",
    ]
      .map((file) =>
        readFileSync(
          resolve(process.cwd(), "products/server/api/admin/products", file),
          "utf8",
        ),
      )
      .join("\n");
    const typeSource = [
      "types/index.get.ts",
      "types/index.post.ts",
      "types/[id].put.ts",
      "types/[id].delete.ts",
    ]
      .map((file) =>
        readFileSync(
          resolve(process.cwd(), "products/server/api/admin/products", file),
          "utf8",
        ),
      )
      .join("\n");

    expect(source).toContain("products:forms:manage");
    expect(typeSource).toContain("products:types:manage");
    expect(`${source}\n${typeSource}`).not.toContain("products:schema:");
  });

  it("allows catalog editors to list current type contracts", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "products/server/api/admin/products/types/index.get.ts",
      ),
      "utf8",
    );
    expect(source).toContain("assertProductsAnyCapability");
    expect(source).toContain("products:catalog:edit");
    expect(source).toContain("products:forms:manage");
  });
});
