/** Test fixtures: throwaway projects in the OS temp dir, cleaned up after each use. */

import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { execFileSync } from "child_process";

export const SAMPLE: Record<string, string> = {
  "src/auth/login.ts": `import { signToken } from "./token.ts";
import { findUser } from "../db/users.ts";
export async function login(name: string, pass: string) {
  const user = findUser(name);
  if (!user) return null;
  return signToken(user.id);
}
`,
  "src/auth/token.ts": `export const TOKEN_TTL = 3600;
export function signToken(id: string) {
  return id + ":" + TOKEN_TTL;
}
export function verifyToken(t: string) {
  return t.split(":")[0];
}
`,
  "src/db/users.ts": `export type User = { id: string; name: string };
const users: User[] = [];
export function findUser(name: string) {
  return users.find((u) => u.name === name);
}
`,
  "src/util/format.ts": `export function pad(n: number) {
  return String(n).padStart(2, "0");
}
`,
  "README.md": "# sample\n",
};

export function makeProject(files: Record<string, string> = SAMPLE): string {
  const root = mkdtempSync(join(tmpdir(), "tome-test-"));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

export async function withProject<T>(
  files: Record<string, string>,
  fn: (root: string) => T | Promise<T>
): Promise<T> {
  const root = makeProject(files);
  try {
    return await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function git(root: string, ...args: string[]): void {
  execFileSync("git", args, {
    cwd: root,
    stdio: "ignore",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
    },
  });
}

export function gitRepo(files: Record<string, string>): string {
  const root = makeProject(files);
  git(root, "init", "-q");
  git(root, "add", ".");
  git(root, "commit", "-qm", "init");
  return root;
}
