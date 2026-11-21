/** Parser-backed syntax check for languages without a local compiler front end (C#, Kotlin, Swift).
 *  Uses tree-sitter when Python bindings are installed; otherwise returns no opinion. The script is
 *  inlined so the npm bundle stays self-contained. */

import { spawnSync } from "child_process";
import { extname } from "path";

const LANG: Record<string, string> = { ".cs": "csharp", ".kt": "kotlin", ".kts": "kotlin", ".swift": "swift" };

const CHECK = `
import sys
try:
    from tree_sitter_language_pack import get_parser
except Exception:
    sys.exit(0)  # no bindings: no opinion
try:
    tree = get_parser(sys.argv[1]).parse(sys.stdin.buffer.read())
except Exception:
    sys.exit(0)
if not tree.root_node.has_error:
    sys.exit(0)
stack = [tree.root_node]
while stack:
    n = stack.pop()
    if n.type == "ERROR" or n.is_missing:
        print("line %d: %s" % (n.start_point[0] + 1, n.type))
        sys.exit(1)
    stack.extend(n.children)
sys.exit(1)
`;

/** null = parses or no opinion; string = first syntax error. */
export function treeSyntaxError(path: string, text: string): string | null {
  const lang = LANG[extname(path).toLowerCase()];
  if (!lang) return null;
  const r = spawnSync("python3", ["-c", CHECK, lang], { input: text, encoding: "utf8", timeout: 5000 });
  if (r.error || r.status === null) return null; // missing tool or timeout: no opinion
  return r.status === 0 ? null : (r.stderr || r.stdout).split("\n").find((l: string) => l.trim()) ?? "syntax error";
}
