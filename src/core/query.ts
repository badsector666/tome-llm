/** Query understanding: identifiers → words, filler removal, light stemming. Shared by ranking and pinning. */

const STOP = new Set(
  `a an the and or but if then else so than as of in on at to for from by with about into onto over under via
   is are was were be been being am do does did done doing have has had having can could should would will shall may might must
   i me my we our us you your he she it its they them their this that these those there here
   what which who whom whose where when why how not no yes any some all each every both either more most other such only own same too very just also
   please thanks thank help tell explain want need let`.split(/\s+/).filter(Boolean)
);

/** "trimToFit" / "trim_to_fit" / "TRIM-TO-FIT" → ["trim","to","fit"]; digits stay attached to their word. */
export function splitWords(s: string): string[] {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Plural-insensitive: tokens → token, entries → entry; leaves "process", "status", "analysis" alone. */
export function stem(w: string): string {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

export const wordsOf = (s: string): string[] => splitWords(s).map(stem);

/** Distinct, stemmed, non-filler tokens of a free-text query. */
export function queryTokens(query: string): string[] {
  const out: string[] = [];
  for (const w of splitWords(query || "")) {
    if (w.length < 2 || STOP.has(w)) continue;
    const s = stem(w);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** 1 = exact word, 0.4 = long-enough prefix either way (implement ~ implementation), 0 = no match. */
export function matchWord(token: string, words: string[]): number {
  if (words.includes(token)) return 1;
  if (token.length < 4) return 0;
  return words.some((w) => w.length >= 4 && (w.startsWith(token) || token.startsWith(w))) ? 0.4 : 0;
}
