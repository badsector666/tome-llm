/** Placement of a declaration matched on `line + " " + next line`: where the header scan resumes and whether the declared name is still on the first line. */
export function joinPlace(line: string, nxt: string, matchLen: number, name: string): { spills: boolean; nameOnFirst: boolean; col: number } {
  const lead = nxt.length - nxt.trimStart().length;
  const spills = matchLen > line.length + 1;
  return { spills, nameOnFirst: !name || (line + " " + nxt.trimStart()).lastIndexOf(name, matchLen) <= line.length, col: spills ? matchLen - line.length - 1 + lead : matchLen };
}
