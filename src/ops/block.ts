/** Block ranges on masked code: where does the `{` block that contains a line start and end? Used to narrow a `let`/`const` shadow from a whole function to its block, and to scope arrow-function parameters. Lines are 1-based; masked text has no braces in strings or comments. */

/** For every line, the 1-based [open,close] line range of its innermost block, or null outside any block. `first` is the line number of masked[0]. */
export function blockMap(masked: string[], first: number): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = new Array(masked.length).fill(null);
  const stack: number[] = [], ranges: [number, number][] = [], owner: number[][] = masked.map(() => []);
  masked.forEach((line, i) => {
    for (const c of line) {
      if (c === "{") stack.push(i);
      else if (c === "}" && stack.length) { const o = stack.pop()!; ranges.push([o, i]); }
    }
    owner[i] = [...stack];
  });
  masked.forEach((_, i) => {
    let best: [number, number] | null = null;
    for (const r of ranges) if (r[0] <= i && r[1] >= i && (!best || r[1] - r[0] < best[1] - best[0])) best = r;
    out[i] = best ? [best[0] + first, best[1] + first] : null;
  });
  return out;
}

/** Range of the block that opens on, or contains, `line` (0-based index into masked). Arrow with `=> {` on the line → that block; otherwise the line itself. */
export function arrowRange(masked: string[], idx: number, first: number): [number, number] {
  if (!/=>\s*\{/.test(masked[idx]) && !/=>\s*$/.test(masked[idx])) return [idx + first, idx + first];
  let depth = 0, started = false;
  for (let i = idx; i < masked.length; i++) {
    for (const c of masked[i].slice(i === idx ? masked[i].search(/=>/) : 0)) {
      if (c === "{") { depth++; started = true; } else if (c === "}") depth--;
    }
    if (started && depth <= 0) return [idx + first, i + first];
  }
  return [idx + first, masked.length - 1 + first];
}
