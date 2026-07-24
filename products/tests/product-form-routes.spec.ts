import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const typeRoutes = [
  "types/index.get.ts",
  "types/index.post.ts",
  "types/[id].put.ts",
  "types/[id].delete.ts",
];

const removedRoutes = [
  "renderers/index.get.ts",
  "fields/index.get.ts",
  "fields/index.post.ts",
  "fields/[id].put.ts",
  "fragments/index.get.ts",
  "fragments/index.post.ts",
  "fragments/[id].put.ts",
  "fragments/[id].delete.ts",
];

describe("Product Type authoring routes", () => {
  it("exports the canonical Product Type handlers", async () => {
    const modules = await Promise.all([
      import("../server/api/admin/products/types/index.get"),
      import("../server/api/admin/products/types/index.post"),
      import("../server/api/admin/products/types/[id].put"),
      import("../server/api/admin/products/types/[id].delete"),
    ]);
    expect(modules.every((module) => typeof module.default === "function"))
      .toBe(true);
  });

  it("uses Product Type capabilities without forms lifecycle roles", () => {
    const source = typeRoutes
      .map((file) =>
        readFileSync(
          resolve(process.cwd(), "products/server/api/admin/products", file),
          "utf8",
        ),
      )
      .join("\n");
    expect(source).toContain("products:types:manage");
    expect(source).not.toContain("products:forms:manage");
    expect(source).not.toContain("products:schema:");
  });

  it("removes Field, Fragment, and renderer discovery routes", () => {
    for (const file of removedRoutes) {
      expect(
        existsSync(
          resolve(process.cwd(), "products/server/api/admin/products", file),
        ),
      ).toBe(false);
    }
  });
});
