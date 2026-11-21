/** Resolve a project-relative path to an absolute file inside the root (symlink-safe). */

import { statSync, realpathSync } from "fs";
import { resolve, relative, isAbsolute } from "path";

export type Confined = { ok: true; abs: string } | { ok: false; error: string };

export function confine(root: string, path: string): Confined {
  if (!path || path.includes("\0")) return { ok: false, error: "invalid-path" };
  const abs = resolve(root, path);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return { ok: false, error: "outside-root" };
  try {
    const real = relative(realpathSync(root), realpathSync(abs));
    if (real.startsWith("..") || isAbsolute(real)) return { ok: false, error: "outside-root" };
    if (!statSync(abs).isFile()) return { ok: false, error: "not-a-file" };
  } catch {
    return { ok: false, error: "missing-file" };
  }
  return { ok: true, abs };
}
