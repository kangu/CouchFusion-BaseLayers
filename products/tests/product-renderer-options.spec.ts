import { describe, expect, it } from "vitest";
import { availableProductRendererIds } from "../server/utils/product-renderer-options";

describe("available product renderers", () => {
  it("keeps bundled order and appends sorted unique custom IDs", () => {
    const ids = availableProductRendererIds([
      "shop:zeta", "core:text", "shop:alpha", "shop:zeta",
    ]);
    expect(ids.slice(0, 2)).toEqual(["core:text", "core:textarea"]);
    expect(ids.slice(-2)).toEqual(["shop:alpha", "shop:zeta"]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
