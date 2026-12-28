import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isPathInsideRoot,
  PathOutsideRootError,
  resolvePathInsideRoot,
} from "./safe-path";

const root = resolve("/srv/app/public/images");

describe("resolvePathInsideRoot", () => {
  it("resolves normal relative paths and nested directories", () => {
    expect(resolvePathInsideRoot(root, "photo.png")).toBe(join(root, "photo.png"));
    expect(resolvePathInsideRoot(root, "nested/photo.png")).toBe(join(root, "nested/photo.png"));
  });

  it("allows names that merely contain dots", () => {
    expect(resolvePathInsideRoot(root, "..hidden.png")).toBe(join(root, "..hidden.png"));
    expect(resolvePathInsideRoot(root, "photo..png")).toBe(join(root, "photo..png"));
    expect(resolvePathInsideRoot(root, "a/../b.png")).toBe(join(root, "b.png"));
  });

  it.each([
    ["parent traversal", "../outside.png"],
    ["sibling with shared prefix", "../images-backup/victim.png"],
    ["nested traversal", "nested/../../outside.png"],
    ["absolute path", "/etc/passwd"],
    ["root directory itself", "."],
    ["empty path", ""],
    ["NUL byte", "photo.png\0.jpg"],
  ])("rejects %s", (_label, candidate) => {
    expect(() => resolvePathInsideRoot(root, candidate)).toThrow(PathOutsideRootError);
  });

  it("handles roots with trailing slashes and relative root paths", () => {
    const relativeRoot = "public/images/";
    expect(() => resolvePathInsideRoot(relativeRoot, "../images-other/x.png")).toThrow(
      PathOutsideRootError,
    );
    expect(resolvePathInsideRoot(relativeRoot, "nested/x.png")).toBe(
      join(resolve(relativeRoot), "nested/x.png"),
    );
  });
});

describe("isPathInsideRoot", () => {
  it("requires strict containment inside the root", () => {
    expect(isPathInsideRoot(root, join(root, "photo.png"))).toBe(true);
    expect(isPathInsideRoot(root, root)).toBe(false);
    expect(isPathInsideRoot(root, join(resolve("/srv/app/public"), "images-backup/photo.png"))).toBe(
      false,
    );
    expect(isPathInsideRoot(root, resolve("/srv/app/public/images/../secret.png"))).toBe(false);
  });
});
