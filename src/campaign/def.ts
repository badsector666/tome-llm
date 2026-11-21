/** User-supplied cascade definitions: strict JSON → CampaignDef, with root-scoped file loading. */

import { readFileSync, realpathSync } from "fs";
import { resolve, relative, isAbsolute } from "path";
import { normalizeBudget } from "../core/tokens.ts";
import type { CampaignDef, PhaseDef } from "./types.ts";

const MAX_PHASES = 16;

const str = (x: unknown): string | undefined =>
  typeof x === "string" && x.trim() ? x.trim() : undefined;
const bool = (x: unknown): boolean | undefined => (typeof x === "boolean" ? x : undefined);
const strs = (x: unknown): string[] | undefined =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === "string" && !!v) : undefined;

/** Parse a JSON string or an already-decoded object. Throws a readable Error on bad input. */
export function parseCascadeDef(input: unknown, fallbackBudget = 900): CampaignDef {
  let raw: any = input;
  if (typeof input === "string") {
    try { raw = JSON.parse(input); } catch (e) { throw new Error(`invalid cascade JSON: ${(e as Error).message}`); }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("cascade definition must be an object");
  const list = raw.phases;
  if (!Array.isArray(list) || !list.length) throw new Error("cascade definition needs a non-empty phases array");
  if (list.length > MAX_PHASES) throw new Error(`cascade definition allows at most ${MAX_PHASES} phases`);

  const totalBudget = normalizeBudget(raw.totalBudget ?? raw.budget, fallbackBudget);
  const phases: PhaseDef[] = list.map((p: any, i: number) => {
    if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error(`phase ${i} must be an object`);
    const id = str(p.id) || `phase${i + 1}`;
    const out: PhaseDef = { id, goal: str(p.goal) || str(p.description) || id, budget: normalizeBudget(p.budget, Math.floor(totalBudget / list.length)) };
    const query = str(p.query); if (query) out.query = query;
    const paths = strs(p.paths); if (paths) out.paths = paths;
    const expose = strs(p.expose); if (expose) out.expose = expose;
    const silent = bool(p.silent); if (silent !== undefined) out.silent = silent;
    const bodies = bool(p.bodies); if (bodies !== undefined) out.bodies = bodies;
    return out;
  });
  return {
    id: str(raw.id) || "custom",
    purpose: str(raw.purpose) || str(raw.goal) || "custom cascade",
    phases, totalBudget,
    fullSkeleton: bool(raw.fullSkeleton) ?? false,
  };
}

/** Read a definition from a path inside the project root. Never follows a path that escapes it. */
export function loadCascadeDef(root: string, path: string, fallbackBudget = 900): CampaignDef {
  const abs = isAbsolute(path) ? resolve(path) : resolve(root, path);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error("cascade definition outside project root");
  let real: string;
  try { real = relative(realpathSync(root), realpathSync(abs)); }
  catch { throw new Error(`cascade definition not found: ${path}`); }
  if (real.startsWith("..") || isAbsolute(real)) throw new Error("cascade definition outside project root");
  let text: string;
  try { text = readFileSync(abs, "utf8"); }
  catch { throw new Error(`cascade definition not readable: ${path}`); }
  return parseCascadeDef(text, fallbackBudget);
}
