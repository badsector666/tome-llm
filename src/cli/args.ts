/** Tiny argv parser: positional words never swallow flag values (`--budget 600` ≠ query "600"). */

export type Args = {
  cmd: string;
  positional: string[];
  has: (flag: string) => boolean;
  num: (flag: string, fallback: number) => number;
  value: (flag: string) => string | undefined;
};

const VALUE_FLAGS = ["--budget", "--only", "--expect", "--old", "--new", "--write-to", "--min", "--catalog", "--plan"];

export function parseArgs(argv: string[], valueFlags: string[] = VALUE_FLAGS): Args {
  const [cmd = "status", ...rest] = argv;
  const positional: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string>();

  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("-")) { positional.push(a); continue; }
    const eq = a.indexOf("=");
    const name = eq < 0 ? a : a.slice(0, eq);
    if (!valueFlags.includes(name)) { flags.add(name); continue; }
    if (eq >= 0) values.set(name, a.slice(eq + 1));
    else if (i + 1 < rest.length) values.set(name, rest[++i]);
  }

  return {
    cmd,
    positional,
    has: (f) => flags.has(f) || values.has(f),
    value: (f) => values.get(f),
    num: (f, fallback) => {
      const n = parseInt(values.get(f) ?? "", 10);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    },
  };
}
