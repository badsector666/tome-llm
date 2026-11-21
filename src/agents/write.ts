/** Create or refresh AGENTS.md and llms.txt: only the managed block changes; user content, links, modes and line endings survive. */

import { lstatSync, readFileSync, realpathSync, statSync, chmodSync } from "fs";
import { join, relative, isAbsolute } from "path";
import { mergeBlock } from "./merge.ts";
import type { MergeAction } from "./merge.ts";
import { projectInfo, renderAgents, renderLlms, agentsHeader, llmsHeader } from "./render.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";

export type GuideResult = { file: string; action: MergeAction | "skipped"; warning?: string; text?: string };
export type GuideOptions = { agents?: boolean; llms?: boolean; check?: boolean; print?: boolean };

export function writeGuides(root: string, opts: GuideOptions = {}): GuideResult[] {
  const info = projectInfo(root);
  const targets = [
    ...(opts.agents === false ? [] : [["AGENTS.md", renderAgents(info), agentsHeader(info)] as const]),
    ...(opts.llms === false ? [] : [["llms.txt", renderLlms(info), llmsHeader(info)] as const]),
  ];
  const results: GuideResult[] = [];
  for (const [file, body, header] of targets) {
    const path = join(root, file);
    let target = path;
    let existing: string | null = null;
    let mode: number | null = null;
    try {
      const st = lstatSync(path);
      if (st.isSymbolicLink()) { // write THROUGH a symlink (e.g. CLAUDE.md → AGENTS.md); never replace it, never leave the project
        target = realpathSync(path);
        const rel = relative(realpathSync(root), target);
        if (rel.startsWith("..") || isAbsolute(rel)) { results.push({ file, action: "skipped", warning: "symlink points outside the project; not touched" }); continue; }
      }
      const real = statSync(target);
      if (!real.isFile()) { results.push({ file, action: "skipped", warning: "not a regular file; not touched" }); continue; }
      mode = real.mode;
      existing = readFileSync(target, "utf8");
    } catch (e: any) {
      if (e?.code !== "ENOENT") { results.push({ file, action: "skipped", warning: `cannot read (${e?.code ?? "error"}); not touched` }); continue; }
      target = path; // missing, or a dangling symlink: create at the original path
    }
    const merged = mergeBlock(existing, body, header);
    if (!opts.check && !opts.print && merged.action !== "unchanged") {
      writeAtomic(target, merged.text);
      if (mode !== null) chmodSync(target, mode & 0o777);
    }
    results.push({ file, action: merged.action, warning: merged.warning, text: opts.print ? merged.text : undefined });
  }
  return results;
}
