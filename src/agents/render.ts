/** Content of the managed blocks: what an agent must know on its first job, plus a deterministic project map. */

import { existsSync, readFileSync } from "fs";
import { join, extname } from "path";
import { walk } from "../snapshot/walk.ts";
import { TOOLS } from "../adapters/mcp/definitions.ts";
import { CONTRACT } from "./contract.ts";

export type ProjectInfo = {
  name: string;
  description: string;
  dirs: { name: string; lang: string }[];
  scripts: [string, string][];
  runner: string;
  entry: string[];
};

const LANG: Record<string, string> = {
  ".ts": "TypeScript", ".tsx": "TypeScript", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
  ".py": "Python", ".vue": "Vue", ".svelte": "Svelte", ".md": "Markdown", ".json": "JSON", ".css": "CSS", ".html": "HTML",
};
const SCRIPTS = ["test", "build", "lint", "typecheck", "check", "dev", "start"];
const RUNNERS: [string, string][] = [["bun.lockb", "bun"], ["bun.lock", "bun"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"]];

function readPackage(root: string): Record<string, any> {
  try {
    const p = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return p && typeof p === "object" && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}
const str = (x: unknown) => (typeof x === "string" ? x : "");

/** Same inputs → same output: no counts, timestamps or hashes, so refreshing the block never creates diff noise. */
export function projectInfo(root: string): ProjectInfo {
  const pkg = readPackage(root);
  const byDir = new Map<string, Map<string, number>>();
  for (const e of walk(root)) {
    const slash = e.rel.indexOf("/");
    if (e.isDir || slash < 0 || !LANG[extname(e.rel).toLowerCase()]) continue;
    const dir = e.rel.slice(0, slash);
    const langs = byDir.get(dir) ?? new Map<string, number>();
    const lang = LANG[extname(e.rel).toLowerCase()];
    langs.set(lang, (langs.get(lang) ?? 0) + 1);
    byDir.set(dir, langs);
  }
  const dirs = [...byDir.entries()]
    .map(([name, langs]) => ({ name, total: [...langs.values()].reduce((a, b) => a + b, 0), lang: [...langs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, 12)
    .map(({ name, lang }) => ({ name, lang }));
  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? SCRIPTS.filter((s) => str(pkg.scripts[s])).map((s) => [s, str(pkg.scripts[s]).slice(0, 70)] as [string, string]) : [];
  const bin = typeof pkg.bin === "string" ? [pkg.bin] : pkg.bin && typeof pkg.bin === "object" ? Object.values(pkg.bin).map(str) : [];
  const entry = [...bin, str(pkg.main)].filter(Boolean).slice(0, 4);
  const first = (scripts[0]?.[1] ?? "").split(" ")[0]; // no lockfile: trust the tool the scripts themselves call
  const runner = RUNNERS.find(([f]) => existsSync(join(root, f)))?.[1] ?? (["bun", "pnpm", "yarn"].includes(first) ? first : "npm");
  return { name: str(pkg.name) || root.split("/").filter(Boolean).pop() || "project", description: str(pkg.description), dirs, scripts, runner, entry };
}

export function renderAgents(i: ProjectInfo): string {
  const map = i.dirs.map((d) => `- \`${d.name}/\` — ${d.lang}`);
  const run = i.scripts.map(([s, cmd]) => `- \`${i.runner} run ${s}\` → \`${cmd}\``);
  return [
    "## Working in this repo with Tome",
    "Token-budgeted code index for LLMs. Use it instead of reading files. (No global install? `bunx tome-llm` or `npx tome-llm`.)",
    "",
    ...CONTRACT,
    ...(map.length ? ["### Project map", ...map, ""] : []),
    ...(i.entry.length ? [`Entry points: ${i.entry.map((e) => `\`${e}\``).join(", ")}`, ""] : []),
    ...(run.length ? ["### Run", ...run, ""] : []),
    `MCP (if connected via \`tome mcp\`): ${TOOLS.map((t) => `\`${t.name}\``).join(" ")}`,
  ].join("\n").trimEnd();
}

export function renderLlms(i: ProjectInfo): string {
  return [
    "## Start here",
    "- [AGENTS.md](AGENTS.md): how to work in this repo with Tome — read first",
    "- First commands: `tome status` → `tome init` (if needed) → `tome task \"<goal>\"`",
    ...(i.dirs.length ? ["", "## Code map", ...i.dirs.map((d) => `- [${d.name}/](${d.name}/): ${d.lang}`)] : []),
  ].join("\n");
}

export const agentsHeader = (i: ProjectInfo) => `# ${i.name} — agent guide`;
export const llmsHeader = (i: ProjectInfo) => `# ${i.name}\n\n> ${i.description || "Codebase indexed with Tome for token-efficient LLM context."}`;
