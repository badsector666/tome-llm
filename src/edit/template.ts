/** Code inside JS/TS template-literal interpolations (`${ … }`). The language masks blank it like string text, so brackets there were invisible to the balance guard. This returns just that code (nested strings and templates skipped); an interpolation that never closes adds a stray "{" so the imbalance shows. */

export function interpolations(text: string): string {
  let out = "";
  const skipString = (i: number, q: string): number => { for (i++; i < text.length && text[i] !== "\n"; i++) { if (text[i] === "\\") i++; else if (text[i] === q) return i + 1; } return i; };
  const template = (start: number): number => {
    let i = start;
    while (i < text.length) {
      if (text[i] === "\\") { i += 2; continue; }
      if (text[i] === "`") return i + 1;
      if (text[i] === "$" && text[i + 1] === "{") {
        let depth = 1; i += 2;
        while (i < text.length && depth > 0) {
          const c = text[i];
          if (c === "`") { i = template(i + 1); continue; }
          if (c === '"' || c === "'") { i = skipString(i, c); continue; }
          if (c === "{") depth++;
          if (c === "}" && --depth === 0) { i++; break; }
          out += c; i++;
        }
        if (depth > 0) out += "{";
        continue;
      }
      i++;
    }
    return i;
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === "`") i = template(i + 1);
    else if (c === '"' || c === "'") i = skipString(i, c);
    else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; }
    else if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; }
    else i++;
  }
  return out;
}
