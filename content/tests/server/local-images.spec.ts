import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getPublicImagesDir, resolveImagePath } from "../../server/utils/local-images";

describe("resolveImagePath", () => {
  it("resolves files inside the public images directory", () => {
    expect(resolveImagePath("photo.png")).toBe(join(getPublicImagesDir(), "photo.png"));
    expect(resolveImagePath("nested/photo.png")).toBe(
      join(getPublicImagesDir(), "nested/photo.png"),
    );
  });

  it.each([
    ["parent traversal", "../outside.png"],
    ["sibling with shared prefix", "../images-backup/victim.png"],
    ["nested traversal", "nested/../../outside.png"],
    ["absolute path", resolve("/tmp/outside.png")],
    ["root directory itself", "."],
  ])("rejects %s", (_label, candidate) => {
    expect(() => resolveImagePath(candidate)).toThrow("Invalid image path");
  });
});
