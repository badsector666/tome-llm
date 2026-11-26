/** Run a CLI command in-process: same router, captured output and exit code, no process spawn. */
import { run } from "../src/cli/main.ts";

class CliExit extends Error {}

export type CliResult = { status: number; stdout: string; stderr: string };

export async function cli(root: string, args: string[]): Promise<CliResult> {
  const out: string[] = [], err: string[] = [];
  const log = console.log, error = console.error, exit = process.exit;
  let status = 0;
  console.log = (...a: unknown[]) => { out.push(a.map(String).join(" ")); };
  console.error = (...a: unknown[]) => { err.push(a.map(String).join(" ")); };
  (process as any).exit = (code = 0): never => { status = code; throw new CliExit(); };
  try {
    await run(args, root);
  } catch (e) {
    if (!(e instanceof CliExit)) { err.push(`tome: ${(e as Error)?.message ?? e}`); status = 1; }
  } finally {
    console.log = log;
    console.error = error;
    (process as any).exit = exit;
  }
  return { status, stdout: out.length ? out.join("\n") + "\n" : "", stderr: err.length ? err.join("\n") + "\n" : "" };
}
