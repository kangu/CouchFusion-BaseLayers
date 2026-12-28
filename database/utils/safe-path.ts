import { isAbsolute, relative, resolve, sep } from "node:path";

/**
 * Shared filesystem path containment helpers for server-side operations on
 * user-supplied relative paths.
 *
 * Never use `target.startsWith(root)` to check containment: a sibling path
 * such as `/data/images-backup/file.png` starts with `/data/images` and would
 * pass. Compare the relative path instead so `..` segments, absolute paths and
 * cross-drive paths are rejected on every platform.
 */

export class PathOutsideRootError extends Error {
  readonly rootDir: string;
  readonly candidatePath: string;

  constructor(rootDir: string, candidatePath: string) {
    super(`Path is outside the allowed directory: ${candidatePath}`);
    this.name = "PathOutsideRootError";
    this.rootDir = rootDir;
    this.candidatePath = candidatePath;
  }
}

/** True when `targetPath` resolves to a location strictly inside `rootDir`. */
export const isPathInsideRoot = (rootDir: string, targetPath: string): boolean => {
  const root = resolve(rootDir);
  const target = resolve(targetPath);
  const rel = relative(root, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

/**
 * Resolves a user-supplied relative path inside `rootDir`. Rejects empty
 * paths, NUL bytes, absolute paths, traversal out of the root (including to a
 * sibling whose name shares the root's prefix), and the root directory itself.
 *
 * The check is lexical; callers that follow symlinks for reads/writes should
 * additionally verify `realpath` containment when untrusted users can create
 * links inside the root.
 */
export const resolvePathInsideRoot = (rootDir: string, relativePath: string): string => {
  if (typeof relativePath !== "string" || !relativePath || relativePath.includes("\0")) {
    throw new PathOutsideRootError(rootDir, String(relativePath));
  }
  const root = resolve(rootDir);
  const target = resolve(root, relativePath);
  if (!isPathInsideRoot(root, target)) {
    throw new PathOutsideRootError(root, relativePath);
  }
  return target;
};
