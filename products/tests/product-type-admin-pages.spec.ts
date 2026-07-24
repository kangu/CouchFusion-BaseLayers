import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const path = (relative: string): string => resolve(process.cwd(), relative);
const source = (relative: string): string =>
  readFileSync(path(relative), "utf8");

describe("Product Type admin pages", () => {
  it("keeps the index browse-only", () => {
    const indexPath = "products/app/pages/admin/products/types/index.vue";
    expect(existsSync(path(indexPath))).toBe(true);
    expect(existsSync(path("products/app/pages/admin/products/types.vue")))
      .toBe(false);
    const index = source(indexPath);

    expect(index).toContain("ProductTypeOverview");
    expect(index).not.toContain("ProductTypeEditor");
    expect(index).not.toContain('v-model="draft"');
    expect(index).toContain("/admin/products/types/new");
    expect(index).toContain("/edit");
  });

  it("provides dedicated protected new and edit routes", () => {
    const newPath = "products/app/pages/admin/products/types/new.vue";
    const editPath = "products/app/pages/admin/products/types/[id]/edit.vue";

    expect(existsSync(path(newPath))).toBe(true);
    expect(existsSync(path(editPath))).toBe(true);

    const newPage = source(newPath);
    const editPage = source(editPath);
    for (const page of [newPage, editPage]) {
      expect(page).toContain('layout: "admin-workspace"');
      expect(page).toContain('middleware: ["auth", "role-auth"]');
      expect(page).toContain('authAllowedRoles: ["admin"]');
      expect(page).toContain("ProductTypeEditor");
    }
    expect(newPage).toContain("createProductTypeDraft");
    expect(editPage).toContain("cloneProductTypeForEditing");
    expect(editPage).toContain("type-not-found");
  });
});
