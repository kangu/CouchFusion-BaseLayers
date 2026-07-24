import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const filesAt = (path: string): string[] =>
  readdirSync(resolve(process.cwd(), path), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);

describe("products consumer build contract", () => {
  it("ships every approved admin page and canonical storefront route", () => {
    expect(filesAt("products/app/pages/admin/products")).toEqual(
      expect.arrayContaining([
        "index.vue",
        "new.vue",
        "[id].vue",
        "categories.vue",
        "migrations.vue",
      ]),
    );
    expect(filesAt("products/app/pages/admin/products/types")).toEqual(
      expect.arrayContaining(["index.vue", "new.vue"]),
    );
    expect(filesAt("products/app/pages/admin/products/types/[id]")).toContain(
      "edit.vue",
    );
    expect(filesAt("products/app/pages/admin/products")).not.toContain("fields.vue");
    expect(filesAt("products/app/pages/admin/products")).not.toContain("fragments.vue");
    expect(filesAt("products/server/api/products")).toEqual(
      expect.arrayContaining(["index.get.ts", "[slug].get.ts"]),
    );
  });

  it("composes orders through the products layer in the consumer fixture", () => {
    const fixture = readFileSync(
      resolve(process.cwd(), "products/tests/fixtures/consumer/nuxt.config.ts"),
      "utf8",
    );
    const orders = fixture.indexOf('"../../../../orders/nuxt.config.ts"');
    expect(orders).toBeGreaterThan(-1);
    expect(fixture).toContain('productsTypeId: "legacy-products-fixture"');
  });

  it("builds the composed Nuxt consumer for production", () => {
    const fixtureDirectory = resolve(
      process.cwd(),
      "products/tests/fixtures/consumer",
    );
    const output = execFileSync("bun", ["run", "build"], {
      cwd: fixtureDirectory,
      env: {
        ...process.env,
        COUCHDB_ADMIN_AUTH: "YWRtaW46Zml4dHVyZQ==",
        COUCHDB_COOKIE_SECRET: "fixture-cookie-secret-2026",
      },
      encoding: "utf8",
      timeout: 120_000,
    });
    expect(output).toContain("Building Nuxt for production");
  }, 130_000);
});
