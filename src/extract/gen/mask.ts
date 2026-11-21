/** Configurable column-preserving mask for non-JS/Python languages: comments and string contents become spaces. */

export type MaskCfg = {
  line: string[]; // line-comment openers: "//", "#", "--"
  commentAfterSpace?: boolean; // a line-comment opener only counts at the start of a word (shell `$#`, `${x#p}`)
  notComment?: string[]; // openers that look like comments but are not (PHP `#[` attributes)
  block?: [string, string][]; // block comments
  nest?: boolean; // block comments nest (Rust, Swift, Kotlin, Scala)
  lineBlock?: [string, string]; // block comment delimited by whole lines (Ruby =begin/=end)
  quotes: string; // single-line string delimiters, e.g. `"'`
  multi?: string[]; // strings that may span lines (Go raw `\``, `"""`, Lua `[[`)
  multiClose?: Record<string, string>; // closers when they differ from the opener
  regex?: boolean; // `/.../` literals (Ruby): a slash after an operator, `(`, `,` or a keyword like `when` opens a regex
  doubleClose?: boolean; // a doubled closer is an escape inside multi-line strings (C# verbatim `""`)
  charLit?: boolean; // `'` opens a string only when it closes within a few chars (Rust lifetimes are not strings)
  percent?: boolean; // Ruby %w[..], %q{..}, %r/../ literals: contents are not code
  heredoc?: RegExp; // group 2 = terminator id
};

export function maskWith(content: string, cfg: MaskCfg): string[] {
  const out: string[] = [];
  let depth = 0; // open block comments
  let openBlock = "";
  let closeBlock = "";
  let strClose = ""; // closer of the multi-line string we are inside
  let rawStr = false; // inside a raw string (Rust r"..."): backslash is not an escape
  let doc: RegExp | null = null; // heredoc terminator
  let inLineBlock = false;
  for (const line of content.split("\n")) {
    if (cfg.lineBlock) {
      if (!inLineBlock && line.startsWith(cfg.lineBlock[0])) inLineBlock = true;
      if (inLineBlock) { out.push(" ".repeat(line.length)); if (line.startsWith(cfg.lineBlock[1])) inLineBlock = false; continue; }
    }
    if (doc) { out.push(" ".repeat(line.length)); if (doc.test(line)) doc = null; continue; }
    let res = "";
    let i = 0;
    const blank = (n: number) => { res += " ".repeat(n); i += n; };
    while (i < line.length) {
      const rest = line.slice(i);
      if (depth > 0) {
        if (rest.startsWith(closeBlock)) { depth--; blank(closeBlock.length); }
        else if (cfg.nest && rest.startsWith(openBlock)) { depth++; blank(openBlock.length); }
        else blank(1);
        continue;
      }
      if (strClose) {
        if (cfg.doubleClose && strClose.length === 1 && rest.startsWith(strClose + strClose)) blank(2);
        else if (rest[0] === "\\" && !rawStr && (strClose === '"' || strClose === "'")) blank(2);
        else if (rest.startsWith(strClose)) { res += strClose; i += strClose.length; strClose = ""; }
        else blank(1);
        continue;
      }
      const blockHit = cfg.block?.find(([o]) => rest.startsWith(o));
      if (blockHit) { depth = 1; openBlock = blockHit[0]; closeBlock = blockHit[1]; blank(blockHit[0].length); continue; }
      if (cfg.line.some((o) => rest.startsWith(o) && !cfg.notComment?.some((n) => rest.startsWith(n)) && (!cfg.commentAfterSpace || i === 0 || /[\s;&|(]/.test(line[i - 1])))) { blank(line.length - i); break; }
      const ml = cfg.multi?.find((o) => rest.startsWith(o));
      if (ml) { rawStr = /^(?:[bc]?r|@|\$@)/.test(ml); strClose = cfg.multiClose?.[ml] ?? ml; res += ml; i += ml.length; continue; }
      const ch = line[i];
      if (cfg.percent && ch === "%" && /[wqriWQRI]/.test(line[i + 1] ?? "")) {
        const open = line[i + 2];
        if (open && "[{(".includes(open)) {
          const close = open === "[" ? "]" : open === "{" ? "}" : ")";
          let j = i + 3;
          while (j < line.length && line[j] !== close) j += line[j] === "\\" ? 2 : 1;
          res += `%${line[i + 1]}${open}${" ".repeat(Math.max(0, Math.min(j, line.length) - i - 3))}${j < line.length ? close : ""}`;
          i = j + 1;
          continue;
        }
      }
      if (cfg.regex && ch === "/" && /(?:^|[(,=~!|&{[;:]|\b(?:when|if|unless|and|or|not|return|case|elsif|while|until|split|match|scan|gsub!?|sub!?|grep|puts))$/.test(res.trimEnd())) {
        let j = i + 1;
        while (j < line.length && line[j] !== "/") j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) { res += "/" + " ".repeat(j - i - 1) + "/"; i = j + 1; continue; }
      }
      if (cfg.quotes.includes(ch) && !(cfg.charLit && ch === "'" && !/^'(?:\\.[^']{0,6}|[^'\\])'/.test(rest))) {
        let j = i + 1;
        while (j < line.length && line[j] !== ch) j += line[j] === "\\" ? 2 : 1;
        res += ch + " ".repeat(Math.max(0, Math.min(j, line.length) - i - 1)) + (j < line.length ? ch : "");
        i = j + 1;
        continue;
      }
      res += ch;
      i++;
    }
    const h = cfg.heredoc?.exec(line);
    if (h && res[h.index] === "<") doc = new RegExp(`^\\s*${h[2]}\\b`);
    out.push(res.slice(0, line.length));
  }
  return out;
}
