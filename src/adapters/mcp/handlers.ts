/** MCP tool handlers. Each returns plain JSON-serializable data; `{ error }` marks failure. */

import { detect } from "../../snapshot/detect.ts";
import { init } from "../../snapshot/init.ts";
import { update } from "../../snapshot/update.ts";
import { materialize, positionString } from "../../core/focus.ts";
import { sliceSymbol } from "../../core/slice.ts";
import { defaultCascade } from "../../campaign/plan.ts";
import { loadCascadeDef, parseCascadeDef } from "../../campaign/def.ts";
import { runCampaign } from "../../campaign/run.ts";
import type { CampaignDef } from "../../campaign/types.ts";
import { gitDelta } from "../git.ts";
import { materializeDiff } from "../../core/diff.ts";
import { resolveRef } from "../../lane/choices.ts";
import { handleLaneTool, LANE_NAMES } from "./handlers-lane.ts";
import { handleOpsTool, OPS_NAMES } from "./handlers-ops.ts";

function runCascade(root: string, purpose: string, maxTokens?: number, defPath?: string, definition?: unknown, fullSkeleton?: boolean) {
  let campaign: CampaignDef;
  try {
    campaign = defPath ? loadCascadeDef(root, defPath, maxTokens)
      : definition !== undefined ? parseCascadeDef(definition, maxTokens)
      : defaultCascade(purpose || "understand codebase", maxTokens);
  } catch (e) { return { error: (e as Error).message }; }
  if (fullSkeleton !== undefined) campaign.fullSkeleton = fullSkeleton;
  const r = runCampaign(root, campaign);
  if (!r || !r.phases.length) return { error: "not ready" };
  return {
    usedTokens: r.usedTokens,
    focus: r.position.focus,
    context: r.context,
    fullSkeleton: !!campaign.fullSkeleton,
    phases: r.phases.map((p) => ({ id: p.id, kept: p.mat.receipt.kept, tok: p.mat.usedTokens, silent: p.silent })),
  };
}

const str = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);
const strs = (x: unknown): string[] | undefined => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : undefined);

export async function handleTool(
  name: string,
  args: Record<string, any> | undefined,
  root: string
): Promise<any> {
  const a: Record<string, any> = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  switch (name) {
    case "tome_detect":
      return { ...detect(root), git: gitDelta(root) };
    case "tome_init": {
      const snap = await init({ root, force: !!a.force, human: !!a.human });
      return { ok: true, hash: snap.hash, files: snap.stats.files, symbols: snap.stats.symbols };
    }
    case "tome_update": {
      const r = await update({ root, human: !!a.human });
      return { ok: true, mode: r.mode, hash: r.snap.hash, changed: r.changed.slice(0, 30) };
    }
    case "tome_position":
      return { position: positionString(root) };
    case "tome_focus": {
      const mat = materialize(root, { query: str(a.query), paths: strs(a.paths), maxTokens: a.maxTokens });
      if (!mat) return { error: "not ready" };
      return { position: mat.position, usedTokens: mat.usedTokens, context: mat.context };
    }
    case "tome_slice": {
      if (typeof a.ref !== "string" || !a.ref) return { error: "ref is required" };
      const r = sliceSymbol(root, resolveRef(root, a.ref), a.maxTokens);
      return r.ok ? r : { error: r.text };
    }
    case "tome_cascade":
      return runCascade(root, a.purpose, a.maxTokens, str(a.def), a.definition, typeof a.fullSkeleton === "boolean" ? a.fullSkeleton : undefined);
    case "tome_diff": {
      const r = materializeDiff(root, { base: str(a.base), maxTokens: a.maxTokens });
      return "error" in r ? { error: r.error } : { base: r.base, usedTokens: r.usedTokens, context: r.context, files: r.files.map((f) => ({ path: f.path, status: f.status, touched: f.touched.map((t) => t.name) })), impact: r.impact, tests: r.tests };
    }
    case "tome_git_delta":
      return gitDelta(root);
    default:
      if (LANE_NAMES.has(name)) return handleLaneTool(name, a, root);
      return OPS_NAMES.has(name) ? handleOpsTool(name, a, root) : { error: `unknown tool ${name}` };
  }
}
