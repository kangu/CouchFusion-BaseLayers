import { describe, expect, it } from "vitest";

describe("migration route contracts", () => {
  it("exports the complete protected workflow", async () => {
    const modules = await Promise.all([
      import("../server/api/admin/products/migrations/discover.post"),
      import("../server/api/admin/products/migrations/dry-run.post"),
      import("../server/api/admin/products/migrations/execute.post"),
      import("../server/api/admin/products/migrations/[id].get"),
      import("../server/api/admin/products/migrations/[id]/retry.post"),
    ]);
    expect(modules.every((module) => typeof module.default === "function")).toBe(
      true,
    );
  });
});
