/** Side artifacts next to the snapshot: optional human summary + .gitignore entry. */

import { writeFileSync, existsSync, readFileSync, appendFileSync } from "fs";
import { join } from "path";
import { getTomeDir } from "./paths.ts";
import type { Snapshot } from "../core/types.ts";

export function writeHumanSummary(root: string, snap: Snapshot): void {
  const top = Object.keys(snap.tree)
    .filter((k) => !k.includes("/"))
    .slice(0, 40)
    .map((k) => `- ${k}${snap.tree[k].kind === "dir" ? "/" : ""}`);
  const lines = [
    `# Tome Snapshot`,
    `Root: ${root}`,
    `Hash: ${snap.hash}`,
    `Files: ${snap.stats.files}`,
    `Symbols: ${snap.stats.symbols}`,
    `Bytes: ${snap.stats.bytes}`,
    ``,
    `## Top-level`,
    ...top,
  ];
  writeFileSync(join(getTomeDir(root), "SUMMARY.md"), lines.join("\n"), "utf8");
}

export function ensureGitignore(root: string): void {
  const gi = join(root, ".gitignore");
  if (!existsSync(gi)) return;
  if (readFileSync(gi, "utf8").includes(".tome")) return;
  appendFileSync(gi, "\n# Tome LLM context index\n.tome/\n", "utf8");
}

/** Everything that should happen right after a snapshot is written. */
export function afterWrite(root: string, snap: Snapshot, human?: boolean): void {
  if (human) writeHumanSummary(root, snap);
  ensureGitignore(root);
}
