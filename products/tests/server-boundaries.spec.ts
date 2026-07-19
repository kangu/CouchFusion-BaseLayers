import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("products server boundaries", () => {
  it("does not import Vue component registries into Nitro services", () => {
    const source = readFileSync(
      resolve(process.cwd(), "products/server/services/schema-service.ts"),
      "utf8",
    );

    expect(source).not.toContain("useProductRendererRegistry");
    expect(source).toContain("bundledProductRendererIds");
  });
});
