/** Which command runs a check (test, typecheck, check, lint, build) in this project. Precedence: package.json script, Makefile target, then the ecosystem's standard command. Data table: add an ecosystem by adding a row. */

import { existsSync, readFileSync } from "fs";
import { join } from "path";

export type Cmd = { cmd: string; args: string[]; via: string };
type Table = Record<string, string[]>;

const ECO: { file: string[]; name: string; cmds: Table }[] = [
  { file: ["Cargo.toml"], name: "cargo", cmds: { test: ["cargo", "test", "-q"], check: ["cargo", "check"], typecheck: ["cargo", "check"], lint: ["cargo", "clippy"], build: ["cargo", "build"] } },
  { file: ["go.mod"], name: "go", cmds: { test: ["go", "test", "./..."], check: ["go", "vet", "./..."], typecheck: ["go", "vet", "./..."], lint: ["go", "vet", "./..."], build: ["go", "build", "./..."] } },
  { file: ["pyproject.toml", "pytest.ini", "setup.cfg", "tox.ini", "requirements.txt"], name: "python", cmds: { test: ["python3", "-m", "pytest", "-q"], typecheck: ["python3", "-m", "mypy", "."], lint: ["python3", "-m", "ruff", "check", "."] } },
];

const json = (p: string): any => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return {}; } };

export function commandFor(root: string, script: string, runner: string): Cmd | null {
  if (json(join(root, "package.json")).scripts?.[script]) return { cmd: runner, args: ["run", script], via: "package.json" };
  try {
    if (new RegExp(`^${script}\\s*:`, "m").test(readFileSync(join(root, "Makefile"), "utf8"))) return { cmd: "make", args: [script], via: "Makefile" };
  } catch { /* no Makefile */ }
  for (const e of ECO) if (e.cmds[script] && e.file.some((f) => existsSync(join(root, f)))) return { cmd: e.cmds[script][0], args: e.cmds[script].slice(1), via: e.name };
  return null;
}
