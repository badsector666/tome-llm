/** Compound identifiers: query words that spell one squashed path word. */

const PATH_WORD = 30, STEM_WORD = 40;

/**
 * Squashed identifiers: the query words "deny list" must find `denylist.py`, "loop guard" → `loopguard/`, and
 * "windows spawn" → `winspawn.py` (an abbreviated head + the exact tail). Checks each adjacent query pair against
 * the file's path words; returns the bonus and which tokens it explains.
 */
export function compoundMatch(f: { pathWords: string[]; stemWords: string[] }, tokens: string[], w: Map<string, number>): { bonus: number; covered: Set<string> } {
  const covered = new Set<string>();
  let bonus = 0;
  if (tokens.length < 2) return { bonus, covered };
  const stem = f.stemWords.join("");
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < tokens.length; i++) {
    pairs.push([tokens[i], tokens[i + 1]]);
    if (i + 2 < tokens.length) pairs.push([tokens[i], tokens[i + 2]]); // one filler word between: "windows process spawn"
  }
  for (const [a, b] of pairs) {
    let hit = 0;
    for (const pw of f.pathWords) {
      if (pw === a + b) { hit = 1; break; }
      // abbreviated head: "win"+"spawn" for windows+spawn (head ≥ 3 chars, tail exact and ≥ 4 chars)
      if (b.length >= 4 && pw.length > b.length + 2 && pw.endsWith(b)) {
        const head = pw.slice(0, pw.length - b.length);
        if (head.length >= 3 && a.startsWith(head)) hit = Math.max(hit, 0.8);
      }
    }
    if (!hit && stem === a + b) hit = 1;
    if (!hit) continue;
    const wt = ((w.get(a) ?? 1) + (w.get(b) ?? 1)) / 2;
    bonus += (PATH_WORD + STEM_WORD) * hit * wt;
    covered.add(a); covered.add(b);
  }
  return { bonus, covered };
}
