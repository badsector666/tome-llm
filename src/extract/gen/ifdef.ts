/** `#if/#else/#endif` can split one brace across branches (`#if X\n if (a) {\n#else\n if (b) {\n#endif ... }`). Counting both branches unbalances the file, so when a conditional's branches do not each balance their own braces, only the first branch is kept. */

const DIRECTIVE = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b/;
const delta = (m: string[], lo: number, hi: number) => {
  let d = 0;
  for (let i = lo; i < hi; i++) for (const ch of m[i]) d += ch === "{" ? 1 : ch === "}" ? -1 : 0;
  return d;
};

export function pruneIfdefs(m: string[]): string[] {
  const out = m.slice();
  const stack: { branches: number[] }[] = []; // line index where each branch of the open conditional starts
  for (let i = 0; i < m.length; i++) {
    const d = DIRECTIVE.exec(m[i]);
    if (!d) continue;
    if (d[1] === "if" || d[1] === "ifdef" || d[1] === "ifndef") stack.push({ branches: [i + 1] });
    else if (d[1] === "elif" || d[1] === "else") stack[stack.length - 1]?.branches.push(i + 1);
    else {
      const g = stack.pop();
      if (!g || g.branches.length < 2) continue;
      const bounds = g.branches.map((start, k) => [start, (g.branches[k + 1] ?? i + 1) - 1] as const).map(([s, e]) => [s, k0(e, i, g, s)] as const);
      if (bounds.every(([s, e]) => delta(m, s, e) === 0)) continue;
      for (const [s, e] of bounds.slice(1)) for (let k = s; k < e; k++) out[k] = " ".repeat(m[k].length);
    }
  }
  return out;
}
// the last branch ends at the #endif line itself; earlier branches end at the next #else/#elif line
const k0 = (e: number, endif: number, g: { branches: number[] }, s: number) => (s === g.branches[g.branches.length - 1] ? endif : e);
