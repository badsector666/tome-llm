// @bun
// src/core/position.ts
var DEFAULT_BUDGET = 800;
function createPosition(snap, focus = [], budget = DEFAULT_BUDGET) {
  return {
    snapshotHash: snap.hash,
    focus: focus.slice(0, 12),
    delta: [],
    budget,
    ts: Date.now()
  };
}
function serializePosition(pos) {
  const f = pos.focus.join(",");
  const d = pos.delta.length ? `|\u0394${pos.delta.join(",")}` : "";
  return `tome:${pos.snapshotHash.slice(0, 8)}|f:${f}${d}|b:${pos.budget}`;
}
function parsePosition(s) {
  if (!s.startsWith("tome:"))
    return null;
  try {
    const [hashPart, rest] = s.slice(5).split("|f:");
    const parts = (rest || "").split("|");
    const focus = (parts[0] || "").split(",").filter(Boolean);
    let delta = [];
    let budget = DEFAULT_BUDGET;
    for (const p of parts.slice(1)) {
      if (p.startsWith("\u0394"))
        delta = p.slice(1).split(",").filter(Boolean);
      if (p.startsWith("b:"))
        budget = parseInt(p.slice(2), 10) || DEFAULT_BUDGET;
    }
    return { snapshotHash: hashPart, focus, delta, budget, ts: Date.now() };
  } catch {
    return null;
  }
}
// src/core/tokens.ts
function estimateTokens(text) {
  if (!text)
    return 0;
  const chars = text.length;
  const words = (text.match(/[A-Za-z0-9_$#]+/g) || []).length;
  return Math.max(1, Math.ceil(chars / 4 + words * 0.15));
}
function clipToTokens(text, max) {
  if (max <= 0)
    return "";
  if (estimateTokens(text) <= max)
    return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = lo + hi + 1 >> 1;
    if (estimateTokens(text.slice(0, mid)) <= max)
      lo = mid;
    else
      hi = mid - 1;
  }
  return text.slice(0, lo);
}
function normalizeBudget(x, fallback) {
  if (typeof x !== "number" || !Number.isFinite(x))
    return fallback;
  return Math.min(1e6, Math.max(0, Math.floor(x)));
}
// src/extract/mask.ts
var REGEX_AFTER = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
var REGEX_KEYWORDS = new Set(["return", "typeof", "case", "void", "delete", "in", "of", "yield", "await"]);
var IDENT = /[\w$]/;
var REGEX_MAX_LEN = 2000;
var REGEX_MAX_MISSES = 32;
function regexEnd(line, i) {
  let inClass = false;
  const stop = Math.min(line.length, i + REGEX_MAX_LEN);
  for (let j = i + 1;j < stop; j++) {
    const c = line[j];
    if (c === "\\")
      j++;
    else if (c === "[")
      inClass = true;
    else if (c === "]")
      inClass = false;
    else if (c === "/" && !inClass)
      return j;
  }
  return -1;
}
function maskSource(content) {
  const out = [];
  let inBlock = false;
  let inTemplate = false;
  for (const line of content.split(`
`)) {
    const res = [];
    let i = 0;
    let prev = "";
    let word = "";
    let inIdent = false;
    let misses = 0;
    while (i < line.length) {
      const ch = line[i];
      const two = line.slice(i, i + 2);
      if (inBlock) {
        if (two === "*/") {
          inBlock = false;
          res.push("  ");
          i += 2;
        } else {
          res.push(" ");
          i++;
        }
        continue;
      }
      if (inTemplate) {
        if (ch === "\\") {
          res.push("  ");
          i += 2;
        } else if (ch === "`") {
          inTemplate = false;
          res.push("`");
          i++;
        } else {
          res.push(" ");
          i++;
        }
        continue;
      }
      if (two === "//") {
        res.push(" ".repeat(line.length - i));
        break;
      }
      if (two === "/*") {
        inBlock = true;
        res.push("  ");
        i += 2;
        continue;
      }
      if (ch === "`") {
        inTemplate = true;
        res.push("`");
        prev = "`";
        word = "";
        i++;
        continue;
      }
      if (ch === "/" && misses < REGEX_MAX_MISSES && (prev === "" || REGEX_AFTER.has(prev) || IDENT.test(prev) && REGEX_KEYWORDS.has(word))) {
        const j = regexEnd(line, i);
        if (j > i) {
          res.push("/" + " ".repeat(j - i - 1) + "/");
          i = j + 1;
          prev = "/";
          word = "";
          continue;
        }
        misses++;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < line.length && line[j] !== ch)
          j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) {
          res.push(ch + " ".repeat(j - i - 1) + ch);
          i = j + 1;
          prev = ch;
          word = "";
          continue;
        }
      }
      if (/\s/.test(ch))
        inIdent = false;
      else if (IDENT.test(ch)) {
        word = inIdent ? word + ch : ch;
        inIdent = true;
        prev = ch;
      } else {
        prev = ch;
        word = "";
        inIdent = false;
      }
      res.push(ch);
      i++;
    }
    out.push(res.join("").slice(0, line.length).padEnd(line.length, " "));
  }
  return out;
}

// src/extract/patterns.ts
var IMPORT_SIDE_EFFECT = /\bimport\s*['"]([^'"\n]+)['"]/g;
var IMPORT_FROM = /\b(?:import|export)\b[^'"`;(=]{0,1200}?\bfrom\s*['"]([^'"\n]+)['"]/g;
var REQUIRE_RE = /\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
var ID = "[\\w$]+";
var FN_START = new RegExp(`\\bfunction\\s*\\*?\\s*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
var FN_EXPR = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^=]+)?=\\s*(?:async\\s+)?function\\b\\s*\\*?\\s*(?:${ID})?\\s*(?:<[^()]*>)?\\s*\\(`);
var ARROW_START = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s*)?(?:<[^()]*>\\s*)?\\(`);
var ARROW_BARE = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s+)?(${ID})\\s*=>`);
var ARROW_TAIL = /^\s*(?::[^=]*)?=>/;
var CLASS_RE = new RegExp(`\\bclass\\s+(?!extends\\b)(${ID})|\\bclass\\s*(?:extends\\b[^{]*)?\\{`);
var TYPE_RE = new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:const\\s+)?(?:type|interface|enum)\\s+(${ID})`);
var CONST_RE = new RegExp(`^export\\s+(?:const|let|var)\\s+(${ID})`);
var SETTER = /^\s*(?:(?:public|private|protected|static|override|abstract|declare)\s+)*set\s+[#\w$]+\s*\(/;
var MODS = "(?:(?:public|private|protected|static|async|override|readonly|abstract|declare|get|set)\\s+)*";
var MEMBER = new RegExp(`^\\s*${MODS}\\*?\\s*([#A-Za-z_$][\\w$]*)\\s*(?:<[^()]*>)?\\s*\\(`);
var MEMBER_ARROW = new RegExp(`^\\s*${MODS}([#A-Za-z_$][\\w$]*)\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(\\(|${ID})`);
var OBJ_OWNER = /(?:^|[;{}\s])(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]*)?=\s*$|(?:exports|module\.exports)\.([\w$]+)\s*=\s*$|^\s*=\s*$|(?:module\.)?exports\s*=\s*$|export\s+default\s*$|([\w$]+)\s*:\s*$/;
var OBJ_METHOD = new RegExp(`^\\s*(?:(?:get|set|async)\\s+|\\*\\s*)*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
var OBJ_PROP = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?\\(`);
var OBJ_PROP_BARE = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(${ID})\\s*=>`);
var EXPORT_FN = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?(?:\\(|(${ID})\\s*=>)`);
var EXPORT_CLASS = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?class\\b`);

// src/extract/range.ts
var MAX_LINES = 4000;
var CONT_END = /(?:[,+\-*/%&|^?:=<>.]|=>)\s*$/;
var CONT_START = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/;
var workFor = (contentLength) => ({ left: Math.max(2000000, contentLength * 16) });
function readParams(raw, masked, i, col) {
  let depth = 0;
  let out = "";
  for (let n = i;n < Math.min(raw.length, i + 12); n++) {
    const start = n === i ? col : 0;
    const m = masked[n];
    for (let k = start;k < m.length; k++) {
      const ch = m[k];
      if (ch === "(") {
        depth++;
        if (depth === 1)
          continue;
      } else if (ch === ")") {
        depth--;
        if (depth === 0) {
          const params = out.replace(/\s+/g, " ").replace(/,\s*$/, "").trim();
          return { params, endLine: n, rest: m.slice(k + 1) };
        }
      }
      out += raw[n][k];
    }
    out += " ";
  }
  return null;
}
function nextCode(masked, from) {
  for (let i = from;i < masked.length; i++)
    if (masked[i].trim())
      return masked[i];
  return null;
}
function findEnd(masked, from, first, work) {
  let depth = 0;
  let sawBrace = false;
  const limit = Math.min(masked.length, from + MAX_LINES);
  for (let i = from;i < limit; i++) {
    const code = i === from && first !== undefined ? first : masked[i];
    if (work && (work.left -= code.length + 1) < 0)
      break;
    for (const ch of code) {
      if (ch === "(" || ch === "[")
        depth++;
      else if (ch === ")" || ch === "]")
        depth--;
      else if (ch === "{") {
        depth++;
        sawBrace = true;
      } else if (ch === "}")
        depth--;
    }
    if (depth > 0)
      continue;
    if (sawBrace || /;\s*$/.test(code))
      return i + 1;
    if (CONT_END.test(code))
      continue;
    const next = nextCode(masked, i + 1);
    if (next === null || !CONT_START.test(next))
      return i + 1;
  }
  return Math.min(masked.length, from + 40);
}

// src/extract/symbols.ts
function extractImports(content) {
  const set = new Set;
  for (const re of [IMPORT_SIDE_EFFECT, IMPORT_FROM, REQUIRE_RE]) {
    const r = new RegExp(re.source, "g");
    let m;
    while (m = r.exec(content))
      if (m[1])
        set.add(m[1]);
  }
  return [...set];
}
function extractSymbols(path, content) {
  const raw = content.split(`
`), masked = maskSource(content), work = workFor(content.length);
  const found = new Map;
  const stack = [];
  const base = { cls: null, obj: null, parens: 0 };
  const cur = () => stack[stack.length - 1] ?? base;
  let pending = null;
  let pendingDepth = 0;
  let angle = 0;
  const add = (name, kind, sig, i, end) => found.set(name, [...found.get(name) ?? [], { sym: { path, name, kind, sig: sig.slice(0, 120), start: i + 1, end }, depth: stack.length }]);
  for (let i = 0;i < masked.length; i++) {
    let declaration = function(n) {
      const l = masked[n];
      if ((m = FN_START.exec(l)) ?? (m = FN_EXPR.exec(l))) {
        const r = readParams(raw, masked, n, m.index + m[0].length - 1);
        if (r) {
          add(m[1], "fn", `function ${m[1]}(${r.params})`, n, findEnd(masked, r.endLine, r.rest, work));
          return;
        }
      }
      if (m = ARROW_START.exec(l)) {
        const r = readParams(raw, masked, n, m.index + m[0].length - 1);
        if (r && ARROW_TAIL.test(r.rest)) {
          add(m[1], "fn", `const ${m[1]} = (${r.params}) =>`, n, findEnd(masked, r.endLine, r.rest, work));
          return;
        }
      }
      if (m = ARROW_BARE.exec(l)) {
        add(m[1], "fn", `const ${m[1]} = (${m[2]}) =>`, n, findEnd(masked, n, undefined, work));
        return;
      }
      if (m = EXPORT_FN.exec(l)) {
        const r = m[2] ? null : readParams(raw, masked, n, m.index + m[0].length - 1);
        if ((r || m[2]) && (m[2] || ARROW_TAIL.test(r.rest) || /^[^;]*\{/.test(r.rest))) {
          add(m[1], "fn", `function ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, r?.rest, work));
          return;
        }
      }
      if (m = EXPORT_CLASS.exec(l)) {
        pending = m[1];
        pendingDepth = stack.length;
        add(m[1], "class", `class ${m[1]}`, n, findEnd(masked, n, undefined, work));
        return;
      }
      if (m = CLASS_RE.exec(l)) {
        pending = m[1] ?? "(class)";
        pendingDepth = stack.length;
        if (m[1])
          add(m[1], "class", `class ${m[1]}`, n, findEnd(masked, n, undefined, work));
        return;
      }
      if (m = TYPE_RE.exec(l)) {
        add(m[1], "type", `type ${m[1]}`, n, findEnd(masked, n, undefined, work));
        return;
      }
      if (m = CONST_RE.exec(l))
        add(m[1], "const", `const ${m[1]}`, n, findEnd(masked, n, undefined, work));
    }, classMember = function(n, cls) {
      const l = masked[n];
      if (m = MEMBER.exec(l)) {
        const r = readParams(raw, masked, n, l.indexOf("(", m.index + m[0].length - 1));
        const body = r && (/^[^;]*\{/.test(r.rest) || /^[^;{]*;/.test(r.rest) || /^[^;{]*$/.test(r.rest) && /^\s*\{/.test(nextCode(masked, r.endLine + 1) ?? ""));
        if (r && body)
          add(`${cls}.${SETTER.test(l) ? "set_" : ""}${m[1]}`, "method", `method ${m[1]}(${r.params})`, n, findEnd(masked, r.endLine, r.rest, work));
      } else if (m = MEMBER_ARROW.exec(l)) {
        const col = l.indexOf(m[2], m.index + m[0].length - m[2].length);
        const r = m[2] === "(" ? readParams(raw, masked, n, col) : null;
        const rest = r ? r.rest : l.slice(col + m[2].length);
        if (ARROW_TAIL.test(rest))
          add(`${cls}.${m[1]}`, "method", `method ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, rest, work));
      }
    }, objectMember = function(n, owner) {
      const l = masked[n];
      if ((m = OBJ_METHOD.exec(l)) ?? (m = OBJ_PROP.exec(l)) ?? (m = OBJ_PROP_BARE.exec(l))) {
        const bare = OBJ_PROP_BARE.test(l), r = bare ? null : readParams(raw, masked, n, l.indexOf("(", m.index + m[0].length - 1));
        if (r || bare)
          add(`${owner}.${SETTER.test(l) ? "set_" : ""}${m[1]}`, "method", `method ${m[1]}(${r ? r.params : m[2]})`, n, findEnd(masked, r ? r.endLine : n, r?.rest, work));
      }
    };
    const line = masked[i], top = cur();
    let m;
    if (top?.cls != null)
      classMember(i, top.cls);
    else if (top?.obj != null)
      objectMember(i, top.obj);
    else
      declaration(i);
    for (let k = 0;k < line.length; k++) {
      const ch = line[k];
      if (ch === "(" || ch === "[")
        cur().parens++;
      else if (ch === ")" || ch === "]")
        cur().parens = Math.max(0, cur().parens - 1);
      else if (pending !== null && ch === "<")
        angle++;
      else if (pending !== null && ch === ">" && line[k - 1] !== "=")
        angle = Math.max(0, angle - 1);
      else if (ch === "{") {
        const body = pending !== null && angle === 0 && cur().parens === 0;
        const owner = !body && stack.length === 0 ? OBJ_OWNER.exec(line.slice(Math.max(0, k - 120), k)) : null;
        const obj = owner ? owner[1] ?? owner[2] ?? owner[3] ?? "(object)" : null;
        stack.push({ cls: body ? pending : null, obj, parens: 0 });
        if (body) {
          pending = null;
          angle = 0;
        }
      } else if (ch === "}")
        stack.pop();
      else if (ch === ";" && stack.length === pendingDepth && angle === 0)
        pending = null;
    }
  }
  const out = [];
  for (const list of found.values())
    list.sort((a, b) => a.depth - b.depth || a.sym.start - b.sym.start).forEach((c, n) => out.push(n ? { ...c.sym, name: `${c.sym.name}#${n + 1}` } : c.sym));
  return out.sort((a, b) => a.start - b.start);
}

// src/extract/resolve-js.ts
function joinRel(dir, rel) {
  const parts = (dir ? dir.split("/") : []).concat(rel.split("/"));
  const out = [];
  for (const p of parts) {
    if (p === "" || p === ".")
      continue;
    if (p === "..")
      out.pop();
    else
      out.push(p);
  }
  return out.join("/");
}
function resolveJsImport(snap, from, imp) {
  const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const base = joinRel(imp.startsWith(".") ? dir : "", imp);
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    base + ".js",
    base.replace(/\.js$/, ".ts"),
    base + "/index.ts",
    base + "/index.js"
  ];
  for (const c of candidates) {
    if (snap.tree[c]?.kind === "file")
      return c;
  }
  return null;
}

// src/extract/py-mask.ts
var OPEN = new Set([..."([{"]);
var CLOSE = new Set([..."}])"]);
var HEADER_AT_COL0 = /^(?:async\s+def|def|class)\s/;
function maskPython(content) {
  const raw = content.split(`
`).map((l) => l.endsWith("\r") ? l.slice(0, -1) : l);
  const masked = [];
  const logical = [];
  let triple = null;
  let depth = 0;
  let backslash = false;
  let single = null;
  for (const line of raw) {
    if (depth > 0 && HEADER_AT_COL0.test(line) && triple === null)
      depth = 0;
    logical.push(depth === 0 && !backslash && triple === null && single === null);
    const out = [];
    let i = 0;
    if (single) {
      let j = 0;
      while (j < line.length && line[j] !== single)
        j += line[j] === "\\" ? 2 : 1;
      if (j < line.length) {
        out.push(" ".repeat(j) + single);
        i = j + 1;
        single = null;
      } else {
        out.push(" ".repeat(line.length));
        i = line.length;
        if (j === line.length)
          single = null;
      }
    }
    while (i < line.length) {
      const ch = line[i];
      if (triple) {
        if (ch === "\\") {
          out.push("  ");
          i += 2;
          continue;
        }
        if (line.startsWith(triple, i)) {
          out.push(triple);
          i += 3;
          triple = null;
          continue;
        }
        out.push(" ");
        i++;
        continue;
      }
      if (ch === "#") {
        out.push(" ".repeat(line.length - i));
        break;
      }
      if (ch === '"' || ch === "'") {
        const t = ch.repeat(3);
        if (line.startsWith(t, i)) {
          triple = t;
          out.push(t);
          i += 3;
          continue;
        }
        let j = i + 1;
        while (j < line.length && line[j] !== ch)
          j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) {
          out.push(ch + " ".repeat(j - i - 1) + ch);
          i = j + 1;
          continue;
        }
        out.push(ch + " ".repeat(line.length - i - 1));
        if (j > line.length)
          single = ch;
        break;
      }
      if (OPEN.has(ch))
        depth++;
      else if (CLOSE.has(ch))
        depth = Math.max(0, depth - 1);
      out.push(ch);
      i++;
    }
    const m = out.join("").slice(0, line.length).padEnd(line.length, " ");
    masked.push(m);
    backslash = triple === null && m.trimEnd().endsWith("\\");
  }
  return { raw, masked, logical };
}

// src/extract/py-symbols.ts
var DEF = /^(async\s+)?def\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?\(/;
var CLASS = /^class\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?/;
var CHAIN = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*/;
var CONST_NAME = /^[A-Z][A-Z0-9_]*$/;
var ANNOTATION = /^\s*(->[^:]*)?:/;
function indentOf(line) {
  let n = 0;
  for (const ch of line) {
    if (ch === " ")
      n++;
    else if (ch === "\t")
      n += 8 - n % 8;
    else
      break;
  }
  return n;
}
var collapse = (s) => s.replace(/\s+/g, " ").trim();
function extractPySymbols(path, content) {
  const { raw, masked, logical } = maskPython(content);
  const found = new Map;
  const stack = [];
  let pending = [];
  let last = -1;
  const closeTo = (indent) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      const e = stack.pop();
      if (e.sym)
        e.sym.end = last + 1;
    }
  };
  const header = (i, lead, matchLen, hasParen) => {
    if (!hasParen)
      return { params: "", ann: "" };
    const r = readParams(raw, masked, i, lead + matchLen - 1);
    if (!r)
      return { params: "...", ann: "" };
    const tail = raw[r.endLine].slice(masked[r.endLine].length - r.rest.length);
    const a = ANNOTATION.exec(r.rest);
    return { params: r.params, ann: a?.[1] ? " " + collapse(tail.slice(r.rest.indexOf("->"), tail.length).split(":")[0]) : "" };
  };
  const statement = (i, indent, text) => {
    const lead = masked[i].length - masked[i].trimStart().length;
    if (text.startsWith("@")) {
      pending.push(text);
      return;
    }
    const decorators = pending;
    pending = [];
    const top = stack[stack.length - 1];
    const skip = !!top && (top.skip || top.kind === "def");
    let m;
    if (m = DEF.exec(text)) {
      const q = top && top.kind === "class" ? `${top.q}.${m[2]}` : m[2];
      const h = header(i, lead, m[0].length, true);
      const sym = { path, name: q, kind: top?.kind === "class" ? "method" : "fn", sig: `${m[1] ? "async " : ""}def ${m[2]}(${h.params})${h.ann}`.slice(0, 120), start: i + 1, end: i + 1 };
      const setter = decorators.some((d) => /\.(setter|deleter)\b/.test(d));
      const record = !skip && !(setter && found.has(q));
      if (record)
        found.set(q, sym);
      stack.push({ indent, kind: "def", q, skip, sym: record ? sym : undefined });
    } else if (m = CLASS.exec(text)) {
      const q = top && top.kind === "class" ? `${top.q}.${m[1]}` : m[1];
      const paren = text[m[0].length] === "(";
      const h = header(i, lead, m[0].length + 1, paren);
      const sym = { path, name: q, kind: "class", sig: `class ${m[1]}${paren ? `(${h.params})` : ""}`.slice(0, 120), start: i + 1, end: i + 1 };
      if (!skip)
        found.set(q, sym);
      stack.push({ indent, kind: "class", q, skip, sym: skip ? undefined : sym });
    } else if (!stack.length && CHAIN.test(text)) {
      let e = i;
      while (e + 1 < raw.length && !logical[e + 1])
        e++;
      for (let rest = text, c;c = CHAIN.exec(rest); rest = rest.slice(c[0].length)) {
        if (CONST_NAME.test(c[1]))
          found.set(c[1], { path, name: c[1], kind: "const", sig: `${c[1]} = \u2026`, start: i + 1, end: e + 1 });
      }
    }
  };
  for (let i = 0;i < raw.length; i++) {
    if (!masked[i].trim())
      continue;
    if (logical[i]) {
      const indent = indentOf(raw[i]);
      closeTo(indent);
      statement(i, indent, masked[i].trim());
    }
    last = i;
  }
  closeTo(-1);
  return [...found.values()].sort((a, b) => a.start - b.start);
}

// src/extract/py-imports.ts
var MAX_NAMES = 24;
var MAX_SPECS = 60;
function statements(content) {
  const { masked, logical } = maskPython(content);
  const out = [];
  masked.forEach((line, i) => {
    if (logical[i])
      out.push(line.trim());
    else if (out.length)
      out[out.length - 1] += " " + line.trim();
  });
  return out;
}
var names = (list) => list.replace(/[()]/g, " ").split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter((n) => /^[A-Za-z_]\w*$/.test(n)).slice(0, MAX_NAMES);
function extractPyImports(content) {
  const set = new Set;
  for (const stmt of statements(content)) {
    for (const part of stmt.split(";")) {
      const s = part.trim();
      let m;
      if (m = /^import\s+(.+)$/.exec(s)) {
        for (const item of m[1].split(",")) {
          const mod = item.trim().split(/\s+as\s+/)[0].trim();
          if (/^[\w.]+$/.test(mod))
            set.add(mod);
        }
      } else if (m = /^from\s+(\.*)([\w.]*)\s+import\s+(.+)$/.exec(s)) {
        const base = m[1] + m[2];
        if (base === "__future__" || !base && !m[1])
          continue;
        if (m[2] || m[1])
          set.add(base);
        for (const n of names(m[3]))
          set.add(base.endsWith(".") ? base + n : `${base}.${n}`);
      }
    }
    if (set.size >= MAX_SPECS)
      break;
  }
  return [...set].slice(0, MAX_SPECS);
}
var parent = (dir) => dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
function resolvePyImport(snap, from, spec) {
  const exists = (p) => snap.tree[p]?.kind === "file";
  const dots = /^\.*/.exec(spec)[0].length;
  const rest = spec.slice(dots).replace(/\./g, "/");
  const at = (base) => {
    const stem = [base, rest].filter(Boolean).join("/");
    if (!stem)
      return null;
    return (rest ? [`${stem}.py`, `${stem}/__init__.py`] : [`${stem}/__init__.py`]).find(exists) ?? null;
  };
  let dir = parent(from);
  if (dots) {
    for (let k = 1;k < dots; k++)
      dir = parent(dir);
    return at(dir);
  }
  for (let d = dir;; d = parent(d)) {
    const hit = at(d);
    if (hit)
      return hit;
    if (!d)
      break;
  }
  return at("src") ?? at("lib");
}

// src/extract/gen/join.ts
function joinPlace(line, nxt, matchLen, name) {
  const lead = nxt.length - nxt.trimStart().length;
  const spills = matchLen > line.length + 1;
  return { spills, nameOnFirst: !name || (line + " " + nxt.trimStart()).lastIndexOf(name, matchLen) <= line.length, col: spills ? matchLen - line.length - 1 + lead : matchLen };
}

// src/extract/gen/ifdef.ts
var DIRECTIVE = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b/;
var delta = (m, lo, hi) => {
  let d = 0;
  for (let i = lo;i < hi; i++)
    for (const ch of m[i])
      d += ch === "{" ? 1 : ch === "}" ? -1 : 0;
  return d;
};
function pruneIfdefs(m) {
  const out = m.slice();
  const stack = [];
  for (let i = 0;i < m.length; i++) {
    const d = DIRECTIVE.exec(m[i]);
    if (!d)
      continue;
    if (d[1] === "if" || d[1] === "ifdef" || d[1] === "ifndef")
      stack.push({ branches: [i + 1] });
    else if (d[1] === "elif" || d[1] === "else")
      stack[stack.length - 1]?.branches.push(i + 1);
    else {
      const g = stack.pop();
      if (!g || g.branches.length < 2)
        continue;
      const bounds = g.branches.map((start, k) => [start, (g.branches[k + 1] ?? i + 1) - 1]).map(([s, e]) => [s, k0(e, i, g, s)]);
      if (bounds.every(([s, e]) => delta(m, s, e) === 0))
        continue;
      for (const [s, e] of bounds.slice(1))
        for (let k = s;k < e; k++)
          out[k] = " ".repeat(m[k].length);
    }
  }
  return out;
}
var k0 = (e, endif, g, s) => s === g.branches[g.branches.length - 1] ? endif : e;

// src/extract/gen/header.ts
var CONT_END2 = /(?:[,+\-*/%&|^?:=<>.\\]|=>|\b(?:new|return|throw|instanceof|extends|implements))\s*$/;
var CONT_START2 = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/;
var MAX_LINES2 = 4000;
var nextCode2 = (m, from, hi) => {
  for (let i = from;i <= hi; i++)
    if (m[i].trim())
      return m[i];
  return null;
};
function header(m, i, col, hi, cont, work, depth0 = 0) {
  let depth = depth0;
  for (let n = i;n <= Math.min(hi, i + MAX_LINES2); n++) {
    const code = m[n];
    if ((work.left -= code.length + 1) < 0)
      break;
    for (let k = n === i ? col : 0;k < code.length; k++) {
      const ch = code[k];
      if (ch === "(" || ch === "[")
        depth++;
      else if (ch === ")" || ch === "]")
        depth = Math.max(0, depth - 1);
      else if (ch === "{" && depth === 0)
        return { line: n, col: k, brace: true };
      else if (ch === ";" && depth === 0)
        return { line: n, col: k, brace: false };
    }
    if (!code.trim() || depth > 0 || CONT_END2.test(code) || cont?.test(code))
      continue;
    const next = nextCode2(m, n + 1, hi);
    if (next === null || !(CONT_START2.test(next) || cont?.test(next)))
      return { line: n, col: code.length, brace: false };
  }
  return { line: i, col: m[i].length, brace: false };
}
function matchBrace(m, i, col, work, open = "{", shut = "}") {
  let depth = 0;
  for (let n = i;n < m.length; n++) {
    const code = m[n];
    if ((work.left -= code.length + 1) < 0)
      return null;
    for (let k = n === i ? col : 0;k < code.length; k++) {
      if (code[k] === open)
        depth++;
      else if (code[k] === shut && --depth === 0)
        return { line: n, col: k };
    }
  }
  return null;
}
function balancedEnd(m, i, line = (n) => m[n]) {
  let depth = 0;
  for (let n = i;n < Math.min(m.length, i + 40); n++) {
    for (const ch of line(n))
      depth += "([{".includes(ch) ? 1 : ")]}".includes(ch) ? -1 : 0;
    if (depth <= 0)
      return n;
  }
  return i;
}
function extraDeclarators(m, i, col, end) {
  const out = [];
  let depth = 0;
  let want = false;
  for (let n = i;n <= end.line; n++) {
    const code = n === end.line ? m[n].slice(0, end.col) : m[n];
    for (let k = n === i ? col : 0;k < code.length; k++) {
      const ch = code[k];
      if ("([{".includes(ch))
        depth++;
      else if (")]}".includes(ch))
        depth--;
      else if (ch === "," && depth === 0)
        want = true;
      else if (want && /[A-Za-z_$]/.test(ch)) {
        const name = /^[\w$]+/.exec(code.slice(k))[0];
        out.push({ name, line: n });
        want = false;
        k += name.length - 1;
      }
    }
  }
  return out;
}
function enumConstants(m, lo, loCol, hi, report) {
  let depth = 0;
  let want = true;
  for (let n = lo;n <= hi; n++) {
    const code = n === lo ? m[n].slice(loCol) : m[n];
    for (let k = 0;k < code.length; k++) {
      const ch = code[k];
      if ("([{".includes(ch))
        depth++;
      else if (")]}".includes(ch))
        depth--;
      else if (ch === ";" && depth === 0)
        return n + 1;
      else if (ch === "," && depth === 0)
        want = true;
      else if (depth === 0 && want && /[A-Za-z_$]/.test(ch) && !/[\w$]/.test(code[k - 1] ?? " ")) {
        const name = /^[\w$]+/.exec(code.slice(k))[0];
        report(name, n);
        want = false;
        k += name.length - 1;
      }
    }
  }
  return hi + 1;
}
function tailEnd(m, close, hi, work) {
  const h = header(m, close.line, close.col + 1, hi, undefined, work);
  return h.line;
}
function tailNames(m, close, hi, work) {
  const end = header(m, close.line, close.col + 1, hi, undefined, work);
  let text = "";
  for (let n = close.line;n <= end.line; n++)
    text += " " + m[n].slice(n === close.line ? close.col + 1 : 0, n === end.line ? end.col : undefined);
  return text.split(",").map((p) => /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*$/.exec(p.replace(/\)\s*\(.*$/, ""))?.[1] ?? "").filter((n) => n && n !== "const");
}

// src/extract/gen/mask.ts
function maskWith(content, cfg) {
  const out = [];
  let depth = 0;
  let openBlock = "";
  let closeBlock = "";
  let strClose = "";
  let rawStr = false;
  let doc = null;
  let inLineBlock = false;
  for (const line of content.split(`
`)) {
    if (cfg.lineBlock) {
      if (!inLineBlock && line.startsWith(cfg.lineBlock[0]))
        inLineBlock = true;
      if (inLineBlock) {
        out.push(" ".repeat(line.length));
        if (line.startsWith(cfg.lineBlock[1]))
          inLineBlock = false;
        continue;
      }
    }
    if (doc) {
      out.push(" ".repeat(line.length));
      if (doc.test(line))
        doc = null;
      continue;
    }
    let res = "";
    let i = 0;
    const blank = (n) => {
      res += " ".repeat(n);
      i += n;
    };
    while (i < line.length) {
      const rest = line.slice(i);
      if (depth > 0) {
        if (rest.startsWith(closeBlock)) {
          depth--;
          blank(closeBlock.length);
        } else if (cfg.nest && rest.startsWith(openBlock)) {
          depth++;
          blank(openBlock.length);
        } else
          blank(1);
        continue;
      }
      if (strClose) {
        if (cfg.doubleClose && strClose.length === 1 && rest.startsWith(strClose + strClose))
          blank(2);
        else if (rest[0] === "\\" && !rawStr && (strClose === '"' || strClose === "'"))
          blank(2);
        else if (rest.startsWith(strClose)) {
          res += strClose;
          i += strClose.length;
          strClose = "";
        } else
          blank(1);
        continue;
      }
      const blockHit = cfg.block?.find(([o]) => rest.startsWith(o));
      if (blockHit) {
        depth = 1;
        openBlock = blockHit[0];
        closeBlock = blockHit[1];
        blank(blockHit[0].length);
        continue;
      }
      if (cfg.line.some((o) => rest.startsWith(o) && !cfg.notComment?.some((n) => rest.startsWith(n)) && (!cfg.commentAfterSpace || i === 0 || /[\s;&|(]/.test(line[i - 1])))) {
        blank(line.length - i);
        break;
      }
      const ml = cfg.multi?.find((o) => rest.startsWith(o));
      if (ml) {
        rawStr = /^(?:[bc]?r|@|\$@)/.test(ml);
        strClose = cfg.multiClose?.[ml] ?? ml;
        res += ml;
        i += ml.length;
        continue;
      }
      const ch = line[i];
      if (cfg.percent && ch === "%" && /[wqriWQRI]/.test(line[i + 1] ?? "")) {
        const open = line[i + 2];
        if (open && "[{(".includes(open)) {
          const close = open === "[" ? "]" : open === "{" ? "}" : ")";
          let j = i + 3;
          while (j < line.length && line[j] !== close)
            j += line[j] === "\\" ? 2 : 1;
          res += `%${line[i + 1]}${open}${" ".repeat(Math.max(0, Math.min(j, line.length) - i - 3))}${j < line.length ? close : ""}`;
          i = j + 1;
          continue;
        }
      }
      if (cfg.regex && ch === "/" && /(?:^|[(,=~!|&{[;:]|\b(?:when|if|unless|and|or|not|return|case|elsif|while|until|split|match|scan|gsub!?|sub!?|grep|puts))$/.test(res.trimEnd())) {
        let j = i + 1;
        while (j < line.length && line[j] !== "/")
          j += line[j] === "\\" ? 2 : 1;
        if (j < line.length) {
          res += "/" + " ".repeat(j - i - 1) + "/";
          i = j + 1;
          continue;
        }
      }
      if (cfg.quotes.includes(ch) && !(cfg.charLit && ch === "'" && !/^'(?:\\.[^']{0,6}|[^'\\])'/.test(rest))) {
        let j = i + 1;
        while (j < line.length && line[j] !== ch)
          j += line[j] === "\\" ? 2 : 1;
        res += ch + " ".repeat(Math.max(0, Math.min(j, line.length) - i - 1)) + (j < line.length ? ch : "");
        i = j + 1;
        continue;
      }
      res += ch;
      i++;
    }
    const h = cfg.heredoc?.exec(line);
    if (h && res[h.index] === "<")
      doc = new RegExp(`^\\s*${h[2]}\\b`);
    out.push(res.slice(0, line.length));
  }
  return out;
}

// src/extract/gen/scan.ts
var MAX_SIG = 120;
var attr = (line) => /^\s*#!?\[/.test(line);
var exprEnd = (m, from, h, hi, work) => {
  const close = matchBrace(m, h.line, h.col, work);
  if (!close || !/\bfun\s/.test(m[from]) || !/\)\s*(?::[^=]*)?=/.test(m.slice(from, h.line + 1).join(" ")))
    return close;
  let end = close;
  for (;; ) {
    const nx = header(m, end.line, end.col + 1, hi, undefined, work);
    if (!nx.brace)
      break;
    let between = "";
    for (let n = end.line;n <= nx.line; n++)
      between += m[n].slice(n === end.line ? end.col + 1 : 0, n === nx.line ? nx.col : undefined) + " ";
    if (!/^\s*(?:[.?:+\-*/%&|^]|\b(?:catch|else|finally)\b)/.test(between))
      break;
    const nc = matchBrace(m, nx.line, nx.col, work);
    if (!nc)
      break;
    end = nc;
  }
  return end;
};
function scanDecls(path, content, spec) {
  const raw = content.split(`
`);
  const m = spec.ifdef ? pruneIfdefs(maskWith(content, spec.mask)) : maskWith(content, spec.mask);
  const work = { left: Math.max(2000000, content.length * 16) };
  const out = [];
  const add = (name, kind, owner, from, end) => out.push({ path, name: owner ? `${owner}.${name}` : name, kind: owner && kind === "fn" ? "method" : kind, sig: raw[from].trim().replace(/\s+/g, " ").slice(0, MAX_SIG), start: from + 1, end: end + 1 });
  function region(lo, loCol, hi, hiCol, owner, ctx) {
    const text = (i2) => {
      let s = i2 === hi ? m[i2].slice(0, hiCol) : m[i2];
      if (spec.blank)
        s = s.replace(spec.blank, (x) => " ".repeat(x.length));
      return i2 === lo && loCol ? " ".repeat(Math.min(loCol, s.length)) + s.slice(loCol) : s;
    };
    let i = lo;
    if (spec.enumCtx === ctx)
      i = enumConstants(m, lo, loCol, hi, (n, line) => add(n, "const", owner, line, line));
    while (i <= hi) {
      const line = text(i);
      if (!line.trim()) {
        i++;
        continue;
      }
      if (spec.skip?.test(line) || attr(line)) {
        i = Math.max(i, balancedEnd(m, i, text)) + 1;
        continue;
      }
      const dead = new Set;
      const find = (l) => {
        for (const rule of spec.rules) {
          if (dead.has(rule) || rule.ctx && !rule.ctx.includes(ctx))
            continue;
          const r = rule.re.exec(l), hit = r && rule.make(r, l);
          if (hit)
            return { r, hit, rule };
        }
        return null;
      };
      let found = find(line), from = i, hl = i;
      let col = found ? found.r[0].length : 0;
      let h = { line: i, col: 0, brace: false };
      const state = { close: null };
      const place = () => {
        const hit = found.hit, text0 = hl > i ? text(hl) : line;
        h = hit.paren ? { line: i, col: line.lastIndexOf("(", col), brace: true } : header(m, hl, "({".includes(text0[col - 1]) ? col - 1 : col, hi, spec.cont, work);
        state.close = h.brace ? hit.paren ? matchBrace(m, h.line, h.col, work, "(", ")") : exprEnd(m, from, h, hi, work) : null;
        if (h.brace && !state.close && hit.open)
          state.close = { line: hi, col: m[hi].length };
      };
      if (found) {
        place();
        while (found && found.hit.needBody && !state.close) {
          dead.add(found.rule);
          found = find(line);
          col = found ? found.r[0].length : 0;
          if (found)
            place();
        }
      }
      if (!found && spec.join && !/[;{}]\s*$/.test(line)) {
        let n = i + 1;
        while (n <= hi && !text(n).trim())
          n++;
        const nxt = n <= hi ? text(n) : "";
        found = nxt ? find(line + " " + nxt.trimStart()) : null;
        if (found) {
          const j = joinPlace(line, nxt, found.r[0].length, found.hit.names?.[0] ?? found.hit.name ?? "");
          col = j.col;
          if (j.spills) {
            hl = n;
            from = j.nameOnFirst ? i : n;
          }
        }
        if (found) {
          place();
          if (found.hit.needBody && !state.close)
            found = null;
        }
      }
      if (found) {
        const { hit } = found, hs = hl, last = state.close ? state.close.line : h.line;
        const names2 = hit.names ?? (hit.name ? [hit.name] : []);
        if (hit.kind)
          for (const n of names2)
            add(n, hit.kind, hit.owner ?? owner, from, last);
        if (hit.declarators && hit.kind)
          for (const d of extraDeclarators(m, hs, col, h))
            add(d.name, hit.kind, hit.owner ?? owner, d.line, d.line);
        if (state.close && hit.open) {
          const qual = hit.as === "" ? owner : hit.as ?? (hit.name ? owner && !hit.owner ? `${owner}.${hit.name}` : hit.name : owner);
          region(h.line, h.col + 1, state.close.line, state.close.col, qual, hit.open);
        }
        if (hit.tail && state.close)
          for (const t of tailNames(m, state.close, hi, work))
            add(t, "type", owner, state.close.line, state.close.line);
        i = (hit.tail && state.close ? Math.max(last, tailEnd(m, state.close, hi, work)) : last) + 1;
        continue;
      }
      const sk = header(m, i, 0, hi, spec.cont, work), skClose = sk.brace ? matchBrace(m, sk.line, sk.col, work) : null;
      i = Math.max(i, skClose ? skClose.line : sk.line) + 1;
    }
  }
  region(0, 0, raw.length - 1, Number.MAX_SAFE_INTEGER, null, "top");
  return out;
}

// src/extract/gen/go.ts
var IDENTS = (s) => s.split(",").map((x) => x.trim()).filter((x) => /^[A-Za-z_]\w*$/.test(x));
var GROUP_ITEM = "(?:[A-Za-z_]\\w*)";
var rules = [
  { ctx: ["top"], re: /^\s*func\s*\(\s*(?:\w+\s+)?\*?\s*(\w+)(?:\s*\[[^\]]*\])?\s*\)\s*(\w+)/, make: (m) => ({ name: m[2], kind: "method", owner: m[1] }) },
  { ctx: ["top"], re: /^\s*func\s+(\w+)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*(type|const|var)\s*\(\s*$/, make: (m) => ({ open: `g:${m[1]}`, paren: true }) },
  { ctx: ["top", "g:type"], re: /^\s*(?:type\s+)?(\w+)(?:\s*\[[^\]]*\])?\s+interface\b/, make: (m) => ({ name: m[1], kind: "class", open: "iface" }) },
  { ctx: ["top", "g:type"], re: /^\s*(?:type\s+)?(\w+)(?:\s*\[[^\]]*\])?\s+struct\b/, make: (m) => ({ name: m[1], kind: "class" }) },
  { ctx: ["top"], re: /^\s*type\s+(\w+)/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["g:type"], re: /^\s*(\w+)\s*(?:=\s*)?\S/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top"], re: /^\s*const\s+(\w+(?:\s*,\s*\w+)*)\b/, make: (m) => ({ names: IDENTS(m[1]), kind: "const" }) },
  { ctx: ["g:const"], re: new RegExp(`^\\s*(${GROUP_ITEM}(?:\\s*,\\s*${GROUP_ITEM})*)\\s*(?:[\\w.*[\\]]+\\s*)?(?:=.*)?$`), make: (m) => ({ names: IDENTS(m[1]), kind: "const" }) },
  { ctx: ["iface"], re: /^\s*([A-Za-z_]\w*)\s*\(/, make: (m) => ({ name: m[1], kind: "method" }) }
];
var goSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ["`"] },
  rules
};

// src/extract/gen/rust.ts
var VIS = "(?:pub(?:\\([^)]*\\))?\\s+)?";
var FN = new RegExp(`^\\s*${VIS}(?:default\\s+)?(?:const\\s+)?(?:async\\s+)?(?:unsafe\\s+)?(?:extern(?:\\s+"[^"]*")?\\s+)?fn\\s+(\\w+)`);
function implOwner(rest) {
  let s = rest.trim();
  if (s.startsWith("<")) {
    let depth = 0;
    let k = 0;
    for (;k < s.length; k++) {
      if (s[k] === "<")
        depth++;
      else if (s[k] === ">" && s[k - 1] !== "-" && --depth === 0)
        break;
    }
    s = s.slice(k + 1).trim();
  }
  s = s.replace(/\{.*$/, "").replace(/\bwhere\b.*$/, "");
  const parts = s.split(/\s+for\s+/);
  const ty = parts[parts.length - 1].trim().replace(/^&\s*(?:'\w+\s+)?(?:mut\s+)?/, "").replace(/^(?:dyn|impl)\s+/, "");
  const m = /^(?:[\w]+::)*([A-Za-z_]\w*)/.exec(ty);
  return m ? m[1] : null;
}
var rules2 = [
  { ctx: ["top", "impl", "trait"], re: FN, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(struct|enum|union)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(?:unsafe\\s+)?(?:auto\\s+)?trait\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "class", open: "trait" }) },
  { ctx: ["top"], re: /^\s*(?:unsafe\s+)?impl\b/, make: (m, line) => {
    const t = implOwner(line.slice(m[0].length));
    return t ? { open: "impl", as: t } : null;
  } },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}mod\\s+(\\w+)`), make: () => ({ open: "top" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}type\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top"], re: new RegExp(`^\\s*${VIS}(?:const|static(?:\\s+mut)?)\\s+(\\w+)\\s*:`), make: (m) => ({ name: m[1], kind: "const" }) }
];
var rustSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "'", charLit: true, multi: ['br##"', 'br#"', 'br"', 'r##"', 'r#"', 'r"', '"'], multiClose: { 'r"': '"', 'br"': '"', 'r##"': '"##', 'r#"': '"#', 'br##"': '"##', 'br#"': '"#' } },
  rules: rules2,
  cont: /^\s*where\b/
};

// src/extract/gen/java.ts
var MOD = "(?:(?:public|protected|private|abstract|static|final|sealed|non-sealed|strictfp|native|synchronized|default|transient|volatile)\\s+)*";
var ANN = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
var GEN = "(?:<.*?>\\s+)?";
var TYPE = "[\\w.$]+(?:<[^()=;]*>)?(?:\\s*\\[\\s*\\])*";
var NOT_METHOD = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "synchronized", "super", "this", "try"]);
var body = (kw) => kw === "enum" ? "enum" : kw.endsWith("interface") ? "iface" : "type";
var rules3 = [
  { ctx: ["top", "type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}(class|interface|enum|record|@interface)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: body(m[1]) }) },
  { ctx: ["type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}${GEN}(?:${TYPE}\\s+)?([A-Za-z_$][\\w$]*)\\s*\\(`), make: (m) => NOT_METHOD.has(m[1]) ? null : { name: m[1], kind: "fn" } },
  {
    ctx: ["type", "iface", "enum"],
    re: new RegExp(`^\\s*${ANN}(${MOD})${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
    make: (m) => /\bstatic\b/.test(m[1]) && /\bfinal\b/.test(m[1]) ? { name: m[2], kind: "const", declarators: true } : null
  }
];
var ifaceField = {
  ctx: ["iface"],
  re: new RegExp(`^\\s*${ANN}${MOD}${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
  make: (m) => ({ name: m[1], kind: "const", declarators: true })
};
var javaSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ['"""'] },
  rules: [rules3[0], rules3[1], rules3[2], ifaceField],
  skip: /^\s*@(?!interface\b)[\w.]+(?:\([^()]*\))?\s*$|^\s*@(?!interface\b)[\w.]+\([^)]*$/,
  cont: /^\s*(?:throws|implements|extends|permits)\b/,
  join: true,
  enumCtx: "enum"
};

// src/extract/gen/php.ts
var ATTR = "(?:#\\[[^\\]]*\\]\\s*)*";
var MOD2 = "(?:(?:public|protected|private|static|final|abstract|readonly|var)\\s+)*";
var BODY = ["type", "penum"];
var rules4 = [
  { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}(?:(?:abstract|final|readonly)\\s+)*(class|interface|trait|enum)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "penum" : "type" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD2}function\\s+&?\\s*(\\w+)\\s*\\(`), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD2}const\\s+(?:[\\w?|\\\\]+\\s+)?(\\w+)\\s*=`), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
  { ctx: ["penum"], re: /^\s*case\s+(\w+)/, make: (m) => ({ name: m[1], kind: "const" }) }
];
var phpSpec = {
  mask: { line: ["//", "#"], notComment: ["#["], block: [["/*", "*/"]], quotes: "", multi: ['"', "'"], heredoc: /<<<\s*(['"]?)([A-Za-z_]\w*)\1/ },
  rules: rules4,
  join: true
};

// src/extract/gen/c.ts
var SCOPE = ["top", "type"];
var NOT_FN = new Set(["if", "for", "while", "switch", "return", "else", "do", "case", "sizeof", "typedef", "using", "namespace", "goto", "throw", "new", "delete", "catch", "try", "defined", "static_assert", "co_return", "co_await", "template"]);
var TPL = "(?:template\\s*<.*?>\\s*)?(?:(?:static|extern|const|volatile|inline)\\s+)*";
var STRIP = /__attribute__\s*\(\(.*?\)\)|\[\[.*?\]\]|alignas\s*\([^)]*\)|__declspec\s*\([^)]*\)/g;
var lastIdent = (s) => {
  const t = s.replace(STRIP, " ").replace(/<.*$/, "").replace(/::/g, "\x01").split(/[:{]/)[0].replace(/\u0001/g, "::").trim().split(/\s+/).map((x) => x.split("::").pop()).filter((x) => x !== "final" && /^[A-Za-z_]\w*$/.test(x));
  return t.length ? t[t.length - 1] : null;
};
function fnHit(m, ctx) {
  const head = m[1].replace(STRIP, " ").trim().split(/\s+/);
  const raw = head[head.length - 1].replace(/^[*&]+/, "");
  if (!raw || NOT_FN.has(head[0]) || NOT_FN.has(raw) || !/^[A-Za-z_~][\w:~]*$|^operator/.test(raw))
    return null;
  const tokens = head.filter((t) => !/^(?:static|inline|extern|virtual|constexpr|explicit|friend|const|volatile|noexcept|override|final|__inline|__inline__|unsigned|signed)$/.test(t));
  const named = raw.includes("::") || raw.startsWith("~") || raw.startsWith("operator");
  if (tokens.length < 2 && !named && ctx !== "type")
    return null;
  if (head.length > 1 && /^(?:operator|\*|&)$/.test(head[head.length - 2]))
    return null;
  const parts = raw.split("::");
  const name = parts.pop();
  return { name, kind: "fn", owner: parts.length ? parts.join(".") : undefined };
}
var FN_HEAD = new RegExp(`^\\s*${TPL}([A-Za-z_~](?:operator\\s*[^\\w\\s(]+|[^(){};=#])*?)\\s*\\(`);
var rules5 = [
  { ctx: SCOPE, re: /^\s*#\s*define\s+([A-Za-z_]\w*)(\()?/, make: (m) => ({ name: m[1], kind: m[2] ? "fn" : "const" }) },
  { ctx: SCOPE, re: /^\s*(?:inline\s+)?namespace\b/, make: () => ({ open: "top", needBody: true }) },
  { ctx: SCOPE, re: /^\s*extern\s+"\s*"\s*\{?/, make: () => ({ open: "top" }) },
  { ctx: SCOPE, re: new RegExp(`^\\s*${TPL}(?:typedef\\s+)?enum\\s+(class|struct)?\\s*([^{;(]*)(?=\\s*(?:\\{|:(?!:)|$))`), make: (m) => {
    const name = lastIdent(m[2]);
    return { name: name ?? undefined, kind: name ? "class" : undefined, open: "enum", as: m[1] && name ? undefined : "", needBody: true, tail: /typedef/.test(m[0]) };
  } },
  { ctx: SCOPE, re: new RegExp(`^\\s*${TPL}(typedef\\s+)?(class|struct|union)\\s+([^{;(]*)(?=\\s*(?:\\{|:(?!:)|$))`), make: (m) => {
    const name = lastIdent(m[3]);
    return { name: name ?? undefined, kind: name ? "class" : undefined, open: "type", as: name ? undefined : "", needBody: true, tail: !!m[1] };
  } },
  { ctx: SCOPE, re: /^\s*using\s+([A-Za-z_]\w*)\s*=/, make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: SCOPE, re: /^\s*typedef\b(?!\s+(?:struct|union|enum|class)\b[^;]*\{)/, make: (_m, line) => {
    const fp = /\(\s*\*+\s*([A-Za-z_]\w*)\s*\)/.exec(line) ?? /([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*;?\s*$/.exec(line);
    return fp ? { name: fp[1], kind: "type" } : null;
  } },
  { ctx: ["top"], re: FN_HEAD, make: (m) => fnHit(m, "top") },
  { ctx: ["type"], re: FN_HEAD, make: (m) => fnHit(m, "type") },
  { ctx: SCOPE, re: /^\s*(?:static\s+)?(?:constexpr|const)\s+[\w:<>*&\s]+?\b([A-Za-z_]\w*)\s*(?:=|\{)/, make: (m) => ({ name: m[1], kind: "const", declarators: true }) }
];
var cSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'` },
  rules: rules5,
  blank: STRIP,
  skip: /^\s*(?:#\s*(?!define\b)\w*|(?:public|private|protected|signals|slots)\s*:\s*$|template\s*<.*>\s*$|(?:__attribute__\s*\(\(.*\)\)|\[\[.*\]\])\s*$)/,
  join: true,
  ifdef: true,
  enumCtx: "enum"
};

// src/extract/gen/csharp.ts
var MOD3 = "(?:(?:public|private|protected|internal|static|abstract|sealed|partial|unsafe|readonly|ref|new|file|virtual|override|async|extern|required|const|volatile)\\s+)*";
var ATTR2 = "(?:\\[[^\\]]*\\]\\s*)*";
var TYPE2 = "[\\w.]+(?:<[^()=;]*>)?\\??(?:\\[[,\\s]*\\])*";
var NOT_MEMBER = new Set(["if", "for", "foreach", "while", "switch", "catch", "return", "new", "throw", "else", "using", "lock", "fixed", "base", "this", "get", "set", "add", "remove", "init", "yield", "await"]);
var NAME = "(operator\\s*[^\\w\\s(]+|(?:[A-Za-z_][\\w<>]*\\.)*[A-Za-z_]\\w*)";
var member = (re) => new RegExp(`^\\s*${ATTR2}${MOD3}${re}`);
var rules6 = [
  { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
  { ctx: ["top", "type"], re: member("(?:delegate\\s+\\S+\\s+)(\\w+)\\s*(?:<[^>]*>)?\\s*\\("), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type"], re: member("(class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: ["type"], re: new RegExp(`^\\s*${ATTR2}(${MOD3})(?:${TYPE2}\\s+)${NAME}\\s*(?:=|;|,)`), make: (m) => /\bconst\b/.test(m[1]) || /\bstatic\b/.test(m[1]) && /\breadonly\b/.test(m[1]) ? { name: m[2], kind: "const", declarators: true } : null },
  { ctx: ["type"], re: member(`(?:${TYPE2}\\s+)?${NAME}\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => NOT_MEMBER.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" } },
  { ctx: ["type"], re: member(`${TYPE2}\\s+${NAME}\\s*(?:\\{|=>)`), make: (m) => NOT_MEMBER.has(m[1]) ? null : { name: m[1], kind: "fn" } }
];
var csharpSpec = {
  mask: { doubleClose: true, line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ['$@"', '@$"', '@"', '"""'], multiClose: { '$@"': '"', '@$"': '"', '@"': '"' } },
  rules: rules6,
  skip: /^\s*(?:#|\[[^\]]*\]\s*$)/,
  cont: /^\s*(?:where|:)\b/,
  join: true,
  ifdef: true,
  enumCtx: "enum"
};

// src/extract/gen/kotlin.ts
var MOD4 = "(?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|inline|value|override|operator|infix|suspend|tailrec|external|lateinit|const|expect|actual|fun(?=\\s+interface)|annotation|enum)\\s+)*";
var ANN2 = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
var at = (re) => new RegExp(`^\\s*${ANN2}${MOD4}${re}`);
var rules7 = [
  { ctx: ["top", "type", "enum"], re: at("companion\\s+object(?:\\s+(\\w+))?"), make: (m) => ({ open: "type", as: m[1] ? undefined : "", name: m[1] ?? undefined, kind: m[1] ? "class" : undefined }) },
  { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN2}((?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|value|annotation|enum|fun|expect|actual|external)\\s+)*)(class|interface|object)\\s+(\\w+)`), make: (m) => ({ name: m[3], kind: "class", open: /\benum\b/.test(m[1]) ? "enum" : "type" }) },
  { ctx: ["top", "type", "enum"], re: at("fun\\s+(?:<[^>]*>\\s+)?(?:[\\w.<>?, ]+\\.)?`?(\\w+)`?\\s*\\("), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top", "type", "enum"], re: at("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN2}(?:(?:public|private|protected|internal)\\s+)*const\\s+val\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "const" }) }
];
var kotlinSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""'] },
  rules: rules7,
  skip: /^\s*(?:@[\w.:]+(?:\([^()]*\))?\s*|@[\w.:]+\([^)]*|(?:import|package)\b.*)$/,
  cont: /^\s*(?:where|:)\b/,
  join: true,
  enumCtx: "enum"
};

// src/extract/gen/swift.ts
var MOD5 = "(?:(?:public|private|fileprivate|internal|open|final|indirect|static|class|mutating|nonmutating|override|convenience|required|lazy|dynamic|nonisolated|weak|unowned|distributed)\\s+)*";
var ATTR3 = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*";
var at2 = (re) => new RegExp(`^\\s*${ATTR3}${MOD5}${re}`);
var BODY2 = ["top", "type", "enum"];
function cases(rest) {
  const names2 = [];
  let depth = 0;
  let want = true;
  for (let k = 0;k < rest.length; k++) {
    const ch = rest[k];
    if ("([<".includes(ch))
      depth++;
    else if (")]>".includes(ch))
      depth--;
    else if (ch === "," && depth === 0)
      want = true;
    else if (want && depth === 0 && /[A-Za-z_]/.test(ch)) {
      const n = /^\w+/.exec(rest.slice(k))[0];
      names2.push(n);
      want = false;
      k += n.length - 1;
    }
  }
  return { names: names2, kind: "const" };
}
var rules8 = [
  { ctx: BODY2, re: at2("extension\\s+([\\w.]+)"), make: (m) => ({ open: "type", as: m[1].split(".").pop() }) },
  { ctx: BODY2, re: at2("(class|struct|enum|protocol|actor)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY2, re: at2("func\\s+(\\w+|[^\\w\\s(<]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["type", "enum"], re: at2("(init|deinit)\\b[?!]?\\s*[(<{]"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: BODY2, re: at2("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["enum"], re: at2("case\\s+(.+)"), make: (m) => cases(m[1].replace(/\/\/.*$/, "")) }
];
var swiftSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: '"', multi: ['"""'] },
  rules: rules8,
  skip: /^\s*(?:@[\w.]+(?:\([^()]*\))?\s*|@[\w.]+\([^)]*|#\w+.*)$/,
  cont: /^\s*where\b/,
  join: true
};

// src/extract/gen/ruby.ts
var rubyMask = { line: ["#"], lineBlock: ["=begin", "=end"], quotes: "\"'`", regex: true, percent: true, heredoc: /<<[-~]?(['"`]?)([A-Za-z_]\w*)\1/ };
var KEYWORD = /(?<![\w.:@$&])(class|module|def|if|unless|while|until|case|begin|for|do|end)(?![\w?!]|\s*:(?!:))/g;
var STMT_START = /(?:^\s*|[=(\[;,|&{<+*]\s*|\b(?:then|else|do|begin|ensure|rescue|and|or|not)\s+)$/;
var DEF_NAME = /^\s*(?:(?:self|[A-Z]\w*)\.)?([A-Za-z_]\w*[?!=]?|\[\]=?|<=>|===?|=~|!=|\*\*|[+\-*/%<>!~^&|]@?|<<|>>|<=|>=)\s*(\()?/;
var CONST = /^\s*([A-Z]\w*)\s*=(?![=~>])/;
function rubySymbols(path, content) {
  const raw = content.split(`
`);
  const m = maskWith(content, rubyMask);
  const out = [];
  const stack = [];
  const inDef = () => stack.some((f) => f.def);
  const owner = () => [...stack].reverse().find((f) => f.qual)?.qual ?? null;
  const push = (sym, qual = null, def = false) => stack.push({ sym, qual, def });
  const record = (name, kind, i) => {
    const own = owner();
    const sym = { path, name: own ? `${own}.${name}` : name, kind: own && kind === "fn" ? "method" : kind, sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 };
    out.push(sym);
    return sym;
  };
  let loop = false;
  for (let i = 0;i < m.length; i++) {
    const line = m[i];
    if (raw[i] === "__END__")
      break;
    if (!inDef()) {
      const c = CONST.exec(line);
      if (c && stack.every((f) => f.qual || !f.sym))
        record(c[1], "const", i);
    }
    for (const k of line.matchAll(KEYWORD)) {
      const kw = k[1];
      const before = line.slice(0, k.index);
      const after = line.slice(k.index + kw.length);
      if (kw === "end") {
        const f = stack.pop();
        if (f?.sym)
          f.sym.end = i + 1;
        continue;
      }
      if (kw === "class" || kw === "module") {
        const mm = /^\s+(?:<<\s*\w+|(?:::)?([A-Z][\w:]*))/.exec(after);
        if (!mm || !mm[1]) {
          push(null);
          continue;
        }
        if (inDef()) {
          push(null);
          continue;
        }
        const own = owner();
        const nm = mm[1].replace(/::/g, ".");
        push(record(nm, "class", i), own ? `${own}.${nm}` : nm);
      } else if (kw === "def") {
        const mm = DEF_NAME.exec(after);
        const endless = mm && (() => {
          let rest = after.slice(mm[0].length - (mm[2] ? 1 : 0));
          if (mm[2]) {
            let d = 0, j = 0;
            for (;j < rest.length; j++) {
              d += rest[j] === "(" ? 1 : rest[j] === ")" ? -1 : 0;
              if (d === 0)
                break;
            }
            rest = rest.slice(j + 1);
          }
          return /^\s*=(?![=~>])/.test(rest);
        })();
        if (inDef() || !mm) {
          if (!endless)
            push(null, null, true);
          continue;
        }
        const sym = record(mm[1], "fn", i);
        if (!endless)
          push(sym, null, true);
      } else if (kw === "do") {
        if (loop)
          loop = false;
        else
          push(null);
      } else if (kw === "while" || kw === "until" || kw === "for") {
        if (STMT_START.test(before)) {
          push(null);
          loop = true;
        }
      } else if (kw === "if" || kw === "unless") {
        if (STMT_START.test(before))
          push(null);
      } else
        push(null);
    }
    if (!/[|&,\\+*/=-]\s*$/.test(line))
      loop = false;
  }
  return out;
}

// src/extract/gen/scala.ts
var MOD6 = "(?:(?:private|protected|final|sealed|abstract|implicit|case|lazy|override|open|inline|transparent|opaque|infix|erased)(?:\\[[^\\]]*\\])?\\s+)*";
var at3 = (re) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD6}${re}`);
var BODY3 = ["top", "type", "enum"];
var rules9 = [
  { ctx: BODY3, re: at3("(class|trait|object|enum)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY3, re: at3("def\\s+(\\w+|[^\\w\\s(\\[:]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: BODY3, re: at3("type\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["enum"], re: /^\s*case\s+(\w+(?:\s*,\s*\w+)*)\s*(?:[(\[]|$|extends)/, make: (m) => ({ names: m[1].split(",").map((s) => s.trim()), kind: "const" }) }
];
var scalaSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""'], charLit: true },
  rules: rules9,
  skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|package\b.*|\w+\s*(?::[^=]*)?=>)\s*$/,
  cont: /^\s*(?:extends|with)\b/,
  join: true
};

// src/extract/gen/dart.ts
var MOD7 = "(?:(?:static|external|factory|abstract|base|final|sealed|interface|const|late|covariant|augment)\\s+)*";
var TYPE3 = "[\\w.]+(?:<[^()=;]*>)?\\??";
var NOT_MEMBER2 = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "assert", "super", "this", "await", "yield", "try"]);
var BODY4 = ["top", "type", "enum"];
var at4 = (re) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD7}${re}`);
var rules10 = [
  { ctx: BODY4, re: at4("(?:(?:abstract|base|final|sealed|interface|mixin)\\s+)*(class|mixin|enum|extension(?:\\s+type)?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
  { ctx: BODY4, re: at4("typedef\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
  { ctx: ["top", "type"], re: at4("const\\s+(?:" + TYPE3 + "\\s+)?(\\w+)\\s*="), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
  { ctx: ["top", "type", "enum"], re: at4(`(?:${TYPE3}\\s+)?(?:(?:get|set)\\s+)?([A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)?)\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => NOT_MEMBER2.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" } },
  { ctx: ["top", "type", "enum"], re: at4(`(?:${TYPE3}\\s+)(?:get|set)\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "fn" }) }
];
var dartSpec = {
  mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""', "'''"] },
  rules: rules10,
  skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|export\b.*|part\b.*|library\b.*)$/,
  cont: /^\s*(?:extends|implements|with|on)\b/,
  join: true,
  enumCtx: "enum"
};

// src/extract/gen/lua.ts
var luaMask = {
  line: ["--"],
  block: [["--[==[", "]==]"], ["--[=[", "]=]"], ["--[[", "]]"]],
  quotes: `"'`,
  multi: ["[==[", "[=[", "[["],
  multiClose: { "[==[": "]==]", "[=[": "]=]", "[[": "]]" }
};
var WORD = /\b(function|if|for|while|do|repeat|until|end)\b/g;
function luaSymbols(path, content) {
  const raw = content.split(`
`);
  const m = maskWith(content, luaMask);
  const out = [];
  const stack = [];
  let loop = false;
  for (let i = 0;i < m.length; i++) {
    const line = m[i];
    for (const k of line.matchAll(WORD)) {
      const kw = k[1];
      const before = line.slice(0, k.index);
      if (/[.:]\s*$/.test(before))
        continue;
      if (kw === "end" || kw === "until") {
        const f = stack.pop();
        if (f)
          f.end = i + 1;
      } else if (kw === "for" || kw === "while") {
        stack.push(null);
        loop = true;
      } else if (kw === "do") {
        if (loop)
          loop = false;
        else
          stack.push(null);
      } else if (kw === "function") {
        let sym = null;
        if (!stack.length) {
          const decl = /^\s*(?:local\s+)?$/.test(before) ? /^\s*([A-Za-z_][\w.:]*)/.exec(line.slice(k.index + 8)) : /(?:^|[\s,;{(])([A-Za-z_][\w.]*)\s*=\s*$/.exec(before);
          if (decl) {
            const parts = decl[1].split(/[.:]/);
            const name = parts.pop();
            const owner = parts.join(".");
            sym = { path, name: owner ? `${owner}.${name}` : name, kind: owner ? "method" : "fn", sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 };
            out.push(sym);
          }
        }
        stack.push(sym);
      } else
        stack.push(null);
    }
    if (loop && !/\b(?:for|while)\b/.test(line) && !/[,=+\-*/<>~(]\s*$/.test(line))
      loop = false;
  }
  return out;
}

// src/extract/gen/shell.ts
var rules11 = [
  { ctx: ["top"], re: /^\s*function\s+([\w.:@-]+)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*([\w.:@-]+)\s*\(\s*\)/, make: (m) => ({ name: m[1], kind: "fn" }) },
  { ctx: ["top"], re: /^\s*(?:readonly|declare\s+-[a-zA-Z]*r[a-zA-Z]*|typeset\s+-[a-zA-Z]*r[a-zA-Z]*)\s+([A-Za-z_]\w*)=/, make: (m) => ({ name: m[1], kind: "const" }) }
];
var shellSpec = {
  mask: { line: ["#"], commentAfterSpace: true, quotes: `"'`, heredoc: /(?<!<)<<-?\s*(['"]?)(\w+)\1/ },
  rules: rules11,
  join: true
};

// src/extract/gen/lines.ts
var indentOf2 = (s) => s.length - s.trimStart().length;
function scanLines(path, content, spec) {
  const raw = content.split(`
`);
  const m = maskWith(content, spec.mask);
  const out = [];
  const marks = [];
  const stack = [];
  let lastNonBlank = 0;
  m.forEach((l, i) => {
    if (l.trim())
      lastNonBlank = i;
  });
  for (let i = 0;i < m.length; i++) {
    const line = m[i];
    if (!line.trim())
      continue;
    const ind = indentOf2(line);
    while (stack.length && (stack[stack.length - 1].until ? stack[stack.length - 1].until.test(line) : stack[stack.length - 1].indent >= ind))
      stack.pop();
    for (const rule of spec.rules) {
      const top = stack[stack.length - 1];
      if (rule.within && top?.label !== rule.within)
        continue;
      if (rule.shallow && ind > (top ? top.indent + 2 : 0))
        continue;
      const r = rule.re.exec(line);
      if (!r)
        continue;
      const name = rule.fmt ? rule.fmt(r, line, m.slice(i, i + 8).join(" ").split(/[{;]/)[0]) : r[rule.name ?? 1];
      if (!name)
        continue;
      const ownerName = rule.owner ? r[rule.owner]?.replace(/::/g, ".") : top?.qual;
      const qual = ownerName ? `${ownerName}.${name}` : name;
      if (rule.dedupe && out.length && out[out.length - 1].name === qual)
        break;
      out.push({ path, name: qual, kind: ownerName && rule.kind === "fn" ? "method" : rule.kind, sig: raw[i].trim().replace(/\s+/g, " ").slice(0, 120), start: i + 1, end: i + 1 });
      marks.push(rule.until);
      if (rule.kind === "class" || rule.scope)
        stack.push({ indent: ind, qual, label: rule.kind, until: rule.until });
      break;
    }
  }
  out.forEach((s, k) => {
    const i = s.start - 1;
    const ind = indentOf2(m[i]);
    let end = i;
    for (let j = i;j <= lastNonBlank; j++) {
      const l = m[j];
      if (marks[k]) {
        end = j;
        if (marks[k].test(l))
          break;
        continue;
      }
      if (j === i || !l.trim())
        continue;
      if (indentOf2(l) <= ind) {
        end = indentOf2(l) === ind && /^\s*(?:end\b|[)\]}])/.test(l) ? j : end;
        break;
      }
      end = j;
    }
    s.end = Math.max(s.start, end + 1);
  });
  return out;
}

// src/extract/gen/layout.ts
var zigSpec = {
  mask: { line: ["//"], quotes: `"'`, multi: [] },
  rules: [
    { re: /^\s*(?:pub\s+)?(?:(?:inline|export|noinline)\s+|extern(?:\s+"[^"]*")?\s+)*fn\s+(\w+)/, kind: "fn" },
    { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*(?:packed\s+|extern\s+)?(?:struct|enum|union|opaque)\b/, kind: "class" },
    { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*error\b/, kind: "type" },
    { re: /^\s*(?:pub\s+)?const\s+([A-Z][A-Z0-9_]*)\s*[:=]/, kind: "const" }
  ]
};
var elixirSpec = {
  mask: { line: ["#"], quotes: `"'`, multi: ['"""', "'''"] },
  rules: [
    { re: /^\s*defmodule\s+([\w.]+)/, kind: "class" },
    { re: /^\s*(?:defp?|defmacrop?|defguardp?|defdelegate)\s+([a-z_]\w*[?!]?)/, kind: "fn", dedupe: true },
    { re: /^\s*@(?:type|typep|opaque)\s+(\w+)/, kind: "type" }
  ]
};
var erlangSpec = {
  mask: { line: ["%"], quotes: `"'` },
  rules: [
    { re: /^-record\(\s*(\w+)/, kind: "class" },
    { re: /^-(?:type|opaque)\s+(\w+)/, kind: "type" },
    { re: /^-define\(\s*(\w+)/, kind: "const" },
    { re: /^([a-z]\w*)\s*\(/, kind: "fn", dedupe: true }
  ]
};
var haskellSpec = {
  mask: { line: ["--"], block: [["{-", "-}"]], nest: true, quotes: '"' },
  rules: [
    { re: /^(?:data|newtype|class)\s+(?:\(.*?\)\s*=>\s*|[A-Z]\w*\s+(?=.*=>)\S+\s*=>\s*)?([A-Z]\w*)/, kind: "class" },
    { re: /^type\s+(?:family\s+)?([A-Z]\w*)/, kind: "type" },
    { re: /^module\s+([\w.]+)/, kind: "class" },
    { re: /^([a-z_][\w']*)\s*::/, kind: "fn", dedupe: true },
    { re: /^(?!(?:data|type|newtype|class|instance|import|module|infix[lr]?|default|deriving|foreign|where|let|in|if|then|else|case|of|do)\b)([a-z_][\w']*)\b/, kind: "fn", dedupe: true }
  ]
};
var ocamlSpec = {
  mask: { line: [], block: [["(*", "*)"]], nest: true, quotes: '"' },
  rules: [
    { re: /^\s*module\s+(?:type\s+)?([A-Z]\w*)/, kind: "class", shallow: true },
    { re: /^\s*type\s+(?:nonrec\s+)?(?:(?:'\w+|\([^)]*\))\s+)?(\w+)/, kind: "type", shallow: true },
    { re: /^\s*(?:let|and)\s+(?:rec\s+)?(?:inline\s+)?([a-z_]\w*)/, kind: "fn", dedupe: true, shallow: true },
    { re: /^\s*(?:val|external)\s+(\w+)/, kind: "fn", shallow: true },
    { re: /^\s*exception\s+(\w+)/, kind: "type", shallow: true }
  ]
};
var juliaSpec = {
  mask: { line: ["#"], block: [["#=", "=#"]], nest: true, quotes: `"'`, multi: ['"""'], charLit: true },
  rules: [
    { re: /^\s*(?:mutable\s+)?struct\s+(\w+)/, kind: "class" },
    { re: /^\s*(?:abstract|primitive)\s+type\s+(\w+)/, kind: "class" },
    { re: /^\s*(?:bare)?module\s+(\w+)/, kind: "class", scope: true },
    { re: /^\s*(?:@\w+\s+)*function\s+(?:[\w.]+\.)?([\w!]+)/, kind: "fn" },
    { re: /^\s*macro\s+(\w+)/, kind: "fn" },
    { re: /^(?:@\w+\s+)*(?:[\w]+\.)*(?!(?:include|using|import|export|return|if|for|while|begin|let|try|end)\b)([A-Za-z_][\w!]*)(?:\{[^}]*\})?\((?:[^)]*\)\s*(?:::\S+\s*)?(?:where\s+.*)?=(?!=)|[^)]*$)/, kind: "fn" },
    { re: /^\s*(?:export\s+)?const\s+(\w+)/, kind: "const" }
  ]
};

// src/extract/gen/layout2.ts
var selector = (line) => {
  const rest = line.replace(/^\s*[-+]\s*\([^)]*\)\s*/, "");
  const parts = [...rest.matchAll(/(\w+)\s*:/g)].map((p) => p[1]);
  return parts.length ? parts.map((p) => p + ":").join("") : /^\w+/.exec(rest)?.[0] ?? "";
};
var C_LIKE = { line: ["//"], block: [["/*", "*/"]], quotes: `"'` };
var rSpec = {
  mask: { line: ["#"], quotes: `"'` },
  rules: [
    { re: /^\s*([A-Za-z_.][\w.]*)\s*(?:<-|=)\s*function\b/, kind: "fn" },
    { re: /^\s*set(?:Ref)?Class\(\s*["']([\w.]+)["']/, kind: "class" },
    { re: /^\s*setGeneric\(\s*["']([\w.]+)["']/, kind: "fn" }
  ]
};
var perlSpec = {
  mask: { line: ["#"], lineBlock: ["=", "=cut"], quotes: `"'` },
  rules: [
    { re: /^\s*package\s+([\w:]+)/, kind: "class", scope: true },
    { re: /^\s*sub\s+(\w+)/, kind: "fn" },
    { re: /^\s*use\s+constant\s+(\w+)/, kind: "const" }
  ]
};
var sqlSpec = {
  mask: { line: ["--"], block: [["/*", "*/"]], quotes: `'"`, multi: ["$$"] },
  rules: [
    { re: /^\s*create\s+(?:or\s+replace\s+)?(?:definer\s*=\s*\S+\s+)?(?:temp(?:orary)?\s+|unique\s+|materialized\s+)?(?:function|procedure)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "fn", until: /;\s*$|^\s*\/\s*$/ },
    { re: /^\s*create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unlogged\s+|materialized\s+)?(?:table|view|type|schema)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "class", until: /;\s*$/ },
    { re: /^\s*create\s+(?:unique\s+)?(?:index|trigger|sequence|extension)\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "type", until: /;\s*$/ }
  ]
};
var protoSpec = {
  mask: C_LIKE,
  rules: [
    { re: /^\s*(?:message|enum|service|extend)\s+([\w.]+)/, kind: "class" },
    { re: /^\s*rpc\s+(\w+)/, kind: "fn" },
    { re: /^\s*([A-Z][A-Z0-9_]*)\s*=\s*-?\d+/, kind: "const", within: "class" }
  ]
};
var terraformSpec = {
  mask: { line: ["#", "//"], block: [["/*", "*/"]], quotes: "'", multi: [] },
  rules: [
    { re: /^\s*(?:resource|data)\s+"([\w-]+)"\s+"([\w-]+)"/, kind: "class", name: 2, owner: 1 },
    { re: /^\s*(?:module|provider)\s+"([\w-]+)"/, kind: "class" },
    { re: /^\s*(?:variable|output)\s+"([\w-]+)"/, kind: "const" }
  ]
};
var objcSpec = {
  mask: C_LIKE,
  rules: [
    { re: /^\s*@(?:interface|implementation|protocol)\s+(\w+)/, kind: "class", until: /^\s*@end\b/ },
    { re: /^\s*[-+]\s*\([^)]*\)\s*(\w+)/, kind: "fn", within: "class", fmt: (_m, _line, rest) => selector(rest) }
  ]
};

// src/extract/gen/registry.ts
var brace = (id, exts, spec) => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanDecls(p, c, spec) });
var layout = (id, exts, spec) => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanLines(p, c, spec) });
var NATIVE = [
  brace("go", [".go"], goSpec),
  brace("rust", [".rs"], rustSpec),
  brace("java", [".java"], javaSpec),
  brace("php", [".php", ".phtml"], phpSpec),
  brace("c", [".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx", ".ipp"], cSpec),
  brace("csharp", [".cs"], csharpSpec),
  brace("kotlin", [".kt", ".kts"], kotlinSpec),
  brace("swift", [".swift"], swiftSpec),
  { id: "ruby", exts: [".rb", ".rake", ".gemspec"], mask: rubyMask, symbols: rubySymbols },
  brace("scala", [".scala", ".sc"], scalaSpec),
  brace("dart", [".dart"], dartSpec),
  { id: "lua", exts: [".lua"], mask: luaMask, symbols: luaSymbols },
  brace("shell", [".sh", ".bash", ".zsh"], shellSpec),
  layout("zig", [".zig"], zigSpec),
  layout("elixir", [".ex", ".exs"], elixirSpec),
  layout("erlang", [".erl", ".hrl"], erlangSpec),
  layout("haskell", [".hs"], haskellSpec),
  layout("ocaml", [".ml", ".mli"], ocamlSpec),
  layout("julia", [".jl"], juliaSpec),
  layout("r", [".R", ".r"], rSpec),
  layout("perl", [".pl", ".pm"], perlSpec),
  layout("sql", [".sql"], sqlSpec),
  layout("proto", [".proto"], protoSpec),
  layout("terraform", [".tf", ".tfvars"], terraformSpec),
  layout("objc", [".m", ".mm"], objcSpec)
];

// src/extract/gen/imports.ts
var indexes = new WeakMap;
var MAX_SPECS2 = 400;
function indexOf(snap) {
  let ix = indexes.get(snap.tree);
  if (ix)
    return ix;
  ix = { byBase: new Map, dirs: new Map };
  for (const [p, n] of Object.entries(snap.tree)) {
    if (n.kind !== "file")
      continue;
    const cut = p.lastIndexOf("/"), base = p.slice(cut + 1), dir = cut < 0 ? "" : p.slice(0, cut);
    ix.byBase.set(base, [...ix.byBase.get(base) ?? [], p]);
    ix.dirs.set(dir, [...ix.dirs.get(dir) ?? [], p]);
  }
  indexes.set(snap.tree, ix);
  return ix;
}
var dirOf = (p) => p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
var common = (a, b) => {
  let k = 0;
  while (k < a.length && a[k] === b[k])
    k++;
  return k;
};
var norm = (p) => {
  const out = [];
  for (const s of p.split("/")) {
    if (s === "..")
      out.pop();
    else if (s && s !== ".")
      out.push(s);
  }
  return out.join("/");
};
function find(snap, from, rel, exts, relative = true) {
  const ix = indexOf(snap);
  for (const ext of exts) {
    const target = rel.endsWith(ext) ? rel : rel + ext;
    if (relative) {
      const here = norm(`${dirOf(from)}/${target}`);
      if (snap.tree[here]?.kind === "file")
        return here;
    }
    const cands = (ix.byBase.get(target.slice(target.lastIndexOf("/") + 1)) ?? []).filter((p) => p === target || p.endsWith("/" + target) && p !== from);
    if (cands.length)
      return cands.sort((a, b) => common(b, from) - common(a, from) || a.length - b.length)[0];
  }
  return null;
}
var lines = (src, re, pick = (m) => m[1]) => {
  const out = new Set;
  for (const l of src.split(`
`)) {
    const m = re.exec(l);
    const v = m && pick(m);
    if (v)
      out.add(v);
    if (out.size >= MAX_SPECS2)
      break;
  }
  return [...out];
};
var dotted = (exts) => (snap, from, spec) => {
  const parts = spec.split(".");
  for (let n = parts.length;n >= 2; n--) {
    const hit = find(snap, from, parts.slice(0, n).join("/"), exts, false);
    if (hit)
      return hit;
  }
  return null;
};
var path = (exts) => (snap, from, spec) => find(snap, from, spec.replace(/^\.\//, ""), exts);
var ns = (sep, exts) => (snap, from, spec) => {
  const parts = spec.split(sep);
  for (let n = 0;n < parts.length; n++) {
    const hit = find(snap, from, parts.slice(n).join("/"), exts, false);
    if (hit)
      return hit;
  }
  return null;
};
function goDir(snap, from, spec) {
  const ix = indexOf(snap), parts = spec.split("/");
  for (let n = 0;n < parts.length - (parts.length > 1 ? 0 : 1); n++) {
    const dir = parts.slice(n).join("/");
    const files = (ix.dirs.get(dir) ?? []).filter((p) => p.endsWith(".go") && !p.endsWith("_test.go") && p !== from).sort();
    if (files.length && (parts.length > 1 || n === 0))
      return files.find((p) => p.endsWith(`/${dir.split("/").pop()}.go`)) ?? files[0];
  }
  return null;
}
function rust(snap, from, spec) {
  const [kind, rest] = [spec.slice(0, 3), spec.slice(4)];
  const dir = from.endsWith("/mod.rs") || /\/(?:lib|main)\.rs$/.test(from) || !from.includes("/") ? dirOf(from) : from.replace(/\.rs$/, "");
  const file = (stem) => [`${stem}.rs`, `${stem}/mod.rs`].find((p) => snap.tree[p]?.kind === "file") ?? null;
  if (kind === "mod")
    return file(norm(`${dir}/${rest}`));
  const segs = rest.split("::");
  let base = dir;
  if (segs[0] === "crate") {
    let d = dirOf(from);
    while (d && !["lib.rs", "main.rs"].some((r) => snap.tree[`${d}/${r}`]))
      d = dirOf(d);
    base = d;
    segs.shift();
  } else if (segs[0] === "super") {
    while (segs[0] === "super") {
      base = dirOf(base);
      segs.shift();
    }
  } else if (segs[0] === "self")
    segs.shift();
  for (let n = segs.length;n >= 1; n--) {
    const hit = file(norm(`${base}/${segs.slice(0, n).join("/")}`));
    if (hit)
      return hit;
  }
  return null;
}
var JVM = (exts) => ({ extract: (s) => lines(s, /^\s*import\s+(?:static\s+)?([\w.]+)(?:\s+as\s+\w+)?\s*;?\s*$/), resolve: dotted(exts) });
var INCLUDE = { extract: (s) => lines(s, /^\s*#\s*(?:include|import)\s+"([^"]+)"/), resolve: path([""]) };
function moduleResolve(exts, key) {
  return (snap, from, spec) => {
    const parts = spec.toLowerCase().split(/[.:]/).filter(Boolean);
    if (!parts.length)
      return null;
    const [root, leaf] = [parts[0], parts[parts.length - 1]];
    const dir = snap.projectModules?.[key + root]?.toLowerCase().replace(/\/$/, "");
    if (dir !== undefined) {
      const pre = dir ? dir + "/" : "";
      let hit = null;
      for (const p of Object.keys(snap.tree)) {
        const lp = p.toLowerCase();
        if (p === from || snap.tree[p]?.kind !== "file" || !exts.some((e) => lp.endsWith(e)) || !lp.startsWith(pre))
          continue;
        if (parts.length > 1 && !lp.slice(pre.length).replace(/\.[^./]+$/, "").split("/").includes(leaf))
          continue;
        if (!hit || common(p, from) > common(hit, from) || common(p, from) === common(hit, from) && p.length < hit.length)
          hit = p;
      }
      if (hit)
        return hit;
    }
    if (parts.length < 2)
      return null;
    let best = null, bestScore = 0;
    for (const p of Object.keys(snap.tree)) {
      if (p === from || snap.tree[p]?.kind !== "file" || !exts.some((e) => p.endsWith(e)))
        continue;
      const segs = p.toLowerCase().replace(/\.[^./]+$/, "").split("/");
      if (!segs.includes(root))
        continue;
      const score = 1 + (segs.includes(leaf) ? 2 : parts.length > 2 && segs.some((s) => parts.includes(s)) ? 1 : 0);
      if (score > bestScore || score === bestScore && best && common(p, from) > common(best, from)) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  };
}
var CSHARP = { extract: (s) => lines(s, /^\s*(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*(?:=\s*([\w.]+))?\s*;?\s*$/, (m) => m[2] ?? m[1]), resolve: moduleResolve([".cs"], "cs:") };
var SWIFT = { extract: (s) => lines(s, /^\s*import\s+(?:(?:typealias|struct|class|enum|protocol|let|var)\s+)?([\w.]+)/), resolve: moduleResolve([".swift"], "swift:") };
var IMPORTS = {
  java: JVM([".java"]),
  kotlin: JVM([".kt", ".java"]),
  csharp: CSHARP,
  swift: SWIFT,
  c: INCLUDE,
  go: { extract: (s) => {
    const out = new Set;
    let block = false;
    for (const l of s.split(`
`)) {
      if (/^\s*import\s*\(/.test(l))
        block = true;
      else if (block && /^\s*\)/.test(l))
        block = false;
      const m = block ? /^\s*(?:[\w.]+\s+)?"([^"]+)"/.exec(l) : /^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/.exec(l);
      if (m)
        out.add(m[1]);
    }
    return [...out];
  }, resolve: goDir },
  rust: { extract: (s) => [...lines(s, /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/, (m) => `mod:${m[1]}`), ...lines(s, /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+((?:crate|super|self)(?:::\w+)+)/, (m) => `use:${m[1]}`)], resolve: rust },
  ruby: { extract: (s) => lines(s, /^\s*require(?:_relative)?\s*\(?\s*['"]([^'"]+)['"]/, (m) => (/require_relative/.test(m[0]) ? "./" : "") + m[1]), resolve: (snap, from, spec) => spec.startsWith("./") ? find(snap, from, spec.slice(2), [".rb"]) : find(snap, from, spec, [".rb"], false) },
  php: { extract: (s) => [...lines(s, /^\s*use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;/, (m) => m[1]), ...lines(s, /(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]\/?([^'"]+\.php)['"]/)], resolve: (snap, from, spec) => spec.endsWith(".php") ? find(snap, from, spec, [".php"]) : ns(/\\/, [".php"])(snap, from, spec) }
};

// src/extract/lang.ts
var javascript = {
  id: "javascript",
  exts: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
  extractSymbols,
  extractImports,
  resolveImport: resolveJsImport,
  maskLines: maskSource
};
var python = {
  id: "python",
  exts: [".py"],
  extractSymbols: extractPySymbols,
  extractImports: extractPyImports,
  resolveImport: resolvePyImport,
  maskLines: (c) => maskPython(c).masked
};
var native = NATIVE.map((n) => ({ id: n.id, exts: n.exts, extractSymbols: n.symbols, extractImports: IMPORTS[n.id]?.extract ?? (() => []), resolveImport: IMPORTS[n.id]?.resolve ?? (() => null), maskLines: n.mask ? (c) => maskWith(c, n.mask) : undefined }));
var LANGUAGES = [javascript, python, ...native];
var byExt = new Map;
for (const l of LANGUAGES)
  for (const e of l.exts)
    byExt.set(e, l);
var CODE_EXTENSIONS = [...byExt.keys()];
function languageOf(path2) {
  const dot = path2.lastIndexOf(".");
  return dot < 0 ? null : byExt.get(path2.slice(dot).toLowerCase()) ?? null;
}
var isCode = (path2) => languageOf(path2) !== null;
var extractSymbolsFor = (path2, content) => languageOf(path2)?.extractSymbols(path2, content) ?? [];
var extractImportsFor = (path2, content) => languageOf(path2)?.extractImports(content) ?? [];

// src/core/imports.ts
function resolveImport(snap, from, imp) {
  return languageOf(from)?.resolveImport(snap, from, imp) ?? null;
}
function boostByImports(snap, scores) {
  const boost = new Map;
  const add = (p, n) => boost.set(p, Math.max(boost.get(p) || 0, n));
  for (const [p, sc] of scores) {
    for (const imp of snap.imports[p] || []) {
      const hit = resolveImport(snap, p, imp);
      if (!hit)
        continue;
      add(hit, Math.floor(sc * 0.35));
      for (const imp2 of snap.imports[hit] || []) {
        const hit2 = resolveImport(snap, hit, imp2);
        if (hit2)
          add(hit2, Math.floor(sc * 0.1));
      }
    }
  }
  for (const [p, b] of boost) {
    const own = scores.get(p) || 0;
    scores.set(p, Math.max(own, b) + 0.15 * Math.min(own, b));
  }
}

// src/core/query.ts
var STOP = new Set(`a an the and or but if then else so than as of in on at to for from by with about into onto over under via
   is are was were be been being am do does did done doing have has had having can could should would will shall may might must
   i me my we our us you your he she it its they them their this that these those there here
   what which who whom whose where when why how not no yes any some all each every both either more most other such only own same too very just also
   please thanks thank help tell explain want need let`.split(/\s+/).filter(Boolean));
function splitWords(s) {
  return s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
function stem(w) {
  if (w.length > 4 && w.endsWith("ies"))
    return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w))
    return w.slice(0, -1);
  return w;
}
var wordsOf = (s) => splitWords(s).map(stem);
function queryTokens(query) {
  const out = [];
  for (const w of splitWords(query || "")) {
    if (w.length < 2 || STOP.has(w))
      continue;
    const s = stem(w);
    if (!out.includes(s))
      out.push(s);
  }
  return out;
}
function matchWord(token, words) {
  if (words.includes(token))
    return 1;
  if (token.length < 4)
    return 0;
  return words.some((w) => w.length >= 4 && (w.startsWith(token) || token.startsWith(w))) ? 0.4 : 0;
}

// src/core/compound.ts
var PATH_WORD = 30;
var STEM_WORD = 40;
function compoundMatch(f, tokens, w) {
  const covered = new Set;
  let bonus = 0;
  if (tokens.length < 2)
    return { bonus, covered };
  const stem2 = f.stemWords.join("");
  const pairs = [];
  for (let i = 0;i + 1 < tokens.length; i++) {
    pairs.push([tokens[i], tokens[i + 1]]);
    if (i + 2 < tokens.length)
      pairs.push([tokens[i], tokens[i + 2]]);
  }
  for (const [a, b] of pairs) {
    let hit = 0;
    for (const pw of f.pathWords) {
      if (pw === a + b) {
        hit = 1;
        break;
      }
      if (b.length >= 4 && pw.length > b.length + 2 && pw.endsWith(b)) {
        const head = pw.slice(0, pw.length - b.length);
        if (head.length >= 3 && a.startsWith(head))
          hit = Math.max(hit, 0.8);
      }
    }
    if (!hit && stem2 === a + b)
      hit = 1;
    if (!hit)
      continue;
    const wt = ((w.get(a) ?? 1) + (w.get(b) ?? 1)) / 2;
    bonus += (PATH_WORD + STEM_WORD) * hit * wt;
    covered.add(a);
    covered.add(b);
  }
  return { bonus, covered };
}

// src/core/role.ts
var TEST_RX = /(^|\/)(tests?|__tests__|spec|specs|e2e)(\/|$)|(^|\/)(test_[^/]*|[^/]*_test\.\w+|[^/]*\.(test|spec)\.\w+|[^/]*tests?\.(java|kt|cs|swift|php|rb)|conftest\.py)$/i;
var AUX_RX = /(^|\/)(experiments?|bench(marks?)?|examples?|samples?|demos?|fixtures?|scripts?|docs?|vendor|third_party|contrib)(\/|$)/i;
function roleFactor(path2, tokens) {
  const lower = path2.toLowerCase();
  if (TEST_RX.test(lower))
    return tokens.some((t) => /^(tests?|spec|specs|e2e|fixtures?|mock|coverage)$/.test(t)) ? 1 : 0.45;
  if (AUX_RX.test(lower)) {
    const segs = lower.split("/").slice(0, -1).flatMap(wordsOf);
    return tokens.some((t) => segs.includes(t) || /^(bench|benchmark|example|demo|script|doc|experiment)s?$/.test(t)) ? 1 : 0.6;
  }
  return 1;
}

// src/core/score.ts
var SRC_PRIOR = 8;
var MIN_RELEVANCE = 6;
var PATH_WORD2 = 30;
var STEM_WORD2 = 40;
var PHRASE = 60;
var DOC_WORD = 16;
var DOC_COVER = 0.5;
var SYM_COVER = 100;
var SYM_FULL = 80;
var SYM_EXACT = 60;
var FILE_COVER = 40;

class FileInfo {
  doc;
  path;
  names;
  blob;
  _pathWords;
  _stemWords;
  _words;
  _docWords;
  constructor(path2, names2, doc = "") {
    this.doc = doc;
    this.path = path2;
    this.names = names2;
    this.blob = (path2 + " " + names2.join(" ") + " " + doc).toLowerCase();
  }
  get docWords() {
    return this._docWords ??= new Set(wordsOf(this.doc));
  }
  get pathWords() {
    return this._pathWords ??= wordsOf(this.path);
  }
  get stemWords() {
    return this._stemWords ??= wordsOf((this.path.split("/").pop() || this.path).replace(/\.[^.]+$/, ""));
  }
  get words() {
    return this._words ??= new Set([...this.pathWords, ...this.names.flatMap(wordsOf)]);
  }
}
var indexCache = new WeakMap;
function buildIndex(snap) {
  const hit = indexCache.get(snap);
  if (hit)
    return hit;
  const names2 = new Map;
  for (const sym of Object.values(snap.symbols)) {
    const list = names2.get(sym.path);
    if (list)
      list.push(sym.name);
    else
      names2.set(sym.path, [sym.name]);
  }
  const index = Object.keys(snap.tree).filter((p) => snap.tree[p].kind === "file").map((p) => new FileInfo(p, names2.get(p) ?? [], snap.docs?.[p]));
  indexCache.set(snap, index);
  return index;
}
function mayMatch(f, tokens) {
  return tokens.some((t) => f.blob.includes(t.length < 4 ? t : t.slice(0, 4)));
}
function idfWeights(index, tokens) {
  const n = index.length || 1;
  const w = new Map;
  for (const t of tokens) {
    const key = t.length < 4 ? t : t.slice(0, 4);
    let df = 0;
    for (const f of index)
      if (f.blob.includes(key) && f.words.has(t))
        df++;
    w.set(t, 0.3 + 0.7 * Math.min(1, Math.log(1 + n / (1 + df)) / Math.log(1 + n)));
  }
  return w;
}
var weightOf = (w, t) => w.get(t) ?? 1;
function symbolScore(name, tokens, w) {
  const words = wordsOf(name);
  if (!words.length || !tokens.length)
    return 0;
  const total = tokens.reduce((s2, t) => s2 + weightOf(w, t), 0);
  let hit = 0, matched = 0;
  for (const t of tokens) {
    const m = matchWord(t, words);
    if (m) {
      hit += m * weightOf(w, t);
      matched++;
    }
  }
  if (!matched)
    return 0;
  const cov = hit / total;
  const shortWords = wordsOf(name.split(".").pop() || name);
  let s = SYM_COVER * cov * (0.5 + 0.5 * Math.min(1, matched / Math.max(1, shortWords.length)));
  if (cov >= 0.999 && tokens.length >= 2)
    s += SYM_FULL;
  if (tokens.length >= 2 && shortWords.length === tokens.length && tokens.every((t) => shortWords.includes(t)))
    s += SYM_EXACT;
  return s;
}
function relevance(f, tokens, w, isSeed, isRecent) {
  let s = (isSeed ? 120 : 0) + (isRecent ? 40 : 0);
  if (!tokens.length)
    return s + 2 * f.names.length;
  const total = tokens.reduce((x, t) => x + weightOf(w, t), 0);
  const all = [...f.words];
  let covered = 0;
  for (const t of tokens) {
    const m = matchWord(t, f.pathWords);
    s += PATH_WORD2 * m * weightOf(w, t);
    if (f.stemWords.includes(t))
      s += STEM_WORD2 * weightOf(w, t);
    const inDoc = +f.docWords.has(t);
    s += DOC_WORD * inDoc * weightOf(w, t);
    covered += Math.max(m, matchWord(t, all), DOC_COVER * inDoc) * weightOf(w, t);
  }
  const joined = tokens.join("");
  if (joined.length >= 4 && f.pathWords.join("").includes(joined))
    s += PHRASE;
  const cm = compoundMatch(f, tokens, w);
  s += cm.bonus;
  for (const t of cm.covered)
    covered += matchWord(t, all) < 1 ? weightOf(w, t) : 0;
  const best = f.names.map((n) => symbolScore(n, tokens, w)).sort((a, b) => b - a);
  s += (best[0] ?? 0) + 0.25 * (best[1] ?? 0);
  if (tokens.length >= 2)
    s += FILE_COVER * (covered / total);
  return s;
}

// src/core/rank.ts
var dirOf2 = (p) => p.slice(0, p.lastIndexOf("/"));
function makeTiebreak(snap, tokens, seed) {
  const dirWords = new Map;
  for (const p of Object.keys(snap.tree)) {
    if (snap.tree[p]?.kind !== "file")
      continue;
    const d = dirOf2(p);
    const set = dirWords.get(d) ?? new Set;
    for (const w of wordsOf(p.split("/").pop() || p))
      set.add(w);
    dirWords.set(d, set);
  }
  const imported = new Set;
  for (const from of seed) {
    for (const spec of snap.imports[from] || []) {
      const hit = resolveImport(snap, from, spec);
      if (hit)
        imported.add(hit);
    }
  }
  return (path2, name) => {
    let s = 0;
    const own = wordsOf(path2.split("/").pop() || path2);
    s += Math.min(1.5, 0.75 * tokens.filter((t) => own.includes(t)).length);
    if (imported.has(path2))
      s += 1.5;
    if (name) {
      const sym = snap.symbols[`${path2}:${name}`];
      if (sym) {
        s += 0.5;
        s += Math.max(0, 0.5 - (name.split(".").length - 1) * 0.25);
      }
    }
    const siblings = dirWords.get(dirOf2(path2));
    if (siblings && tokens.some((t) => own.includes(t)) && tokens.some((t) => !own.includes(t) && siblings.has(t)))
      s += 1.5;
    return Math.min(3, s);
  };
}
function rankScored(snap, query, seed = [], recent = [], limit = 10, exclude = new Set, prefilter = true) {
  const tokens = queryTokens(query);
  const seedSet = new Set(seed);
  const recentSet = new Set(recent);
  const index = buildIndex(snap);
  const w = idfWeights(index, tokens);
  const tie = makeTiebreak(snap, tokens, seedSet);
  const scores = new Map;
  for (const f of index) {
    const isSeed = seedSet.has(f.path), isRecent = recentSet.has(f.path);
    if (prefilter && tokens.length && !isSeed && !isRecent && !mayMatch(f, tokens))
      continue;
    const rel = relevance(f, tokens, w, isSeed, isRecent);
    const pl = f.path.toLowerCase();
    const prior = (pl.startsWith("src/") ? SRC_PRIOR : 0) - (pl.endsWith(".md") || pl === "package.json" ? 5 : 0);
    const factor = isSeed ? 1 : roleFactor(f.path, tokens);
    if (tokens.length ? rel >= MIN_RELEVANCE : rel + prior > 0) {
      let best, bestScore = -1;
      for (const n of f.names) {
        const sc = symbolScore(n, tokens, w);
        if (sc > bestScore) {
          bestScore = sc;
          best = n;
        }
      }
      scores.set(f.path, (rel + prior) * factor + (tokens.length ? tie(f.path, best) : 0));
    }
  }
  boostByImports(snap, scores);
  for (const p of exclude)
    scores.delete(p);
  if (scores.size === 0 && tokens.length) {
    for (const f of index) {
      if (!exclude.has(f.path) && tokens.some((t) => f.path.toLowerCase().includes(t)))
        scores.set(f.path, 10);
    }
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([path2, score]) => ({ path: path2, score }));
}
function rankPaths(snap, query, seed = [], recent = []) {
  return rankScored(snap, query, seed, recent).map((r) => r.path);
}

// src/core/pack.ts
import { join as join3 } from "path";

// src/extract/skeleton.ts
function skeletonParts(path2, content) {
  const imports = extractImportsFor(path2, content).join(", ");
  const entries = extractSymbolsFor(path2, content).map((s) => ({ name: s.name, sig: s.sig }));
  return { imports, entries };
}

// src/core/trim.ts
var NO_WEIGHTS = new Map;
function render(path2, entries, keep) {
  const lines2 = entries.filter((_, i) => keep.has(i)).map((e) => e.sig);
  const hidden = entries.length - keep.size;
  return [path2, ...lines2, ...hidden > 0 ? [`\u2026+${hidden}`] : []].join(`
`);
}
function trimByRelevance(path2, entries, room, tokens) {
  const order = entries.map((e, i) => ({ i, s: tokens.length ? symbolScore(e.name, tokens, NO_WEIGHTS) : 0 })).sort((a, b) => b.s - a.s || a.i - b.i);
  const keep = new Set;
  let spent = estimateTokens(path2) + 4;
  for (const { i } of order) {
    const cost = estimateTokens(entries[i].sig) + 1;
    if (spent + cost > room)
      continue;
    keep.add(i);
    spent += cost;
  }
  while (keep.size && estimateTokens(render(path2, entries, keep)) > room) {
    keep.delete(order.filter((o) => keep.has(o.i)).pop().i);
  }
  return keep.size ? render(path2, entries, keep) : null;
}

// src/snapshot/walk.ts
import { readdirSync, lstatSync, readFileSync } from "fs";
import { join as join2, extname } from "path";

// src/adapters/git.ts
import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
function run(args, cwd) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 16 * 1024 * 1024
    });
  } catch {
    return "";
  }
}
function parsePorcelainZ(out) {
  const parts = out.split("\x00");
  const paths = [];
  for (let i = 0;i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4)
      continue;
    paths.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C")
      i++;
  }
  return paths;
}
function gitDelta(root = process.cwd()) {
  if (!existsSync(join(root, ".git"))) {
    return { available: false, changed: [], message: "not a git repo" };
  }
  const head = run(["rev-parse", "--short", "HEAD"], root).trim();
  if (!head)
    return { available: false, changed: [], message: "git not available" };
  const changed = parsePorcelainZ(run(["status", "--porcelain", "-z", "-uall"], root));
  return { available: true, head, changed, message: changed.length ? `${changed.length} dirty` : "clean" };
}
function gitFileSet(root) {
  try {
    const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 256 * 1024 * 1024
    });
    return new Set(out.split("\x00").filter(Boolean));
  } catch {
    return null;
  }
}
var BULK_COMMIT_FILES = 30;
function gitLogPaths(root, n = 20) {
  if (!existsSync(join(root, ".git")))
    return [];
  const out = run(["log", "--name-only", "--pretty=format:%x00", "-n", String(n)], root);
  const set = new Set;
  for (const commit of out.split("\x00")) {
    const files = commit.split(`
`).map((l) => l.trim()).filter(Boolean);
    if (files.length > BULK_COMMIT_FILES)
      continue;
    for (const p of files)
      if (!p.startsWith("."))
        set.add(p);
  }
  return [...set];
}

// src/snapshot/walk.ts
var IGNORE = new Set([
  "node_modules",
  ".git",
  ".tome",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  "vendor",
  "__pycache__",
  ".venv",
  "target",
  "bin",
  "obj",
  "venv",
  "site-packages"
]);
var CODE_EXT = new Set([...CODE_EXTENSIONS, ".json", ".md", ".css", ".html", ".vue", ".svelte"]);
var MAX_DEPTH = 64;
function walk(root, maxDepth = MAX_DEPTH) {
  const out = [];
  const listed = gitFileSet(root);
  const listedDirs = new Set;
  for (const f of listed ?? [])
    for (let i = f.indexOf("/");i > 0; i = f.indexOf("/", i + 1))
      listedDirs.add(f.slice(0, i));
  function rec(dir, prefix, depth) {
    if (depth > maxDepth)
      return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const name = ent.name;
      if (IGNORE.has(name) || name.startsWith("."))
        continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if (listed && (ent.isDirectory() ? !listedDirs.has(rel) : !listed.has(rel)))
        continue;
      if (ent.isSymbolicLink())
        continue;
      const abs = join2(dir, name);
      let st;
      try {
        st = lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        out.push({ abs, rel, size: 0, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: true });
        rec(abs, rel, depth + 1);
      } else if (st.isFile() && CODE_EXT.has(extname(name).toLowerCase())) {
        out.push({ abs, rel, size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, isDir: false });
      }
    }
  }
  rec(root, "", 0);
  return out;
}
function tryReadText(abs) {
  try {
    return readFileSync(abs, "utf8");
  } catch {
    return null;
  }
}
function readText(abs) {
  try {
    return readFileSync(abs, "utf8");
  } catch {
    return "";
  }
}

// src/core/receipt.ts
function emptyReceipt(budget, query) {
  return { budget, used: 0, kept: [], dropped: [], items: [], headerCost: 0, query };
}
function formatReceipt(r) {
  const lines2 = [
    `receipt budget=${r.budget} used=${r.used} kept=${r.kept.length} dropped=${r.dropped.length}`
  ];
  if (r.query)
    lines2.push(`q:${r.query}`);
  for (const it of r.items) {
    const mark = it.kept ? "+" : "-";
    lines2.push(`${mark} ${it.path} tok=${it.cost} ${it.reason}`);
  }
  return lines2.join(`
`);
}

// src/core/pack.ts
var MIN_TRIM_TOKENS = 12;
var SEP = 1;
function packContext(root, snap, focus, budget, header2, query, scores) {
  const receipt = emptyReceipt(budget, query);
  receipt.headerCost = estimateTokens(header2);
  const tokens = queryTokens(query ?? "");
  const blocks = [];
  let used = receipt.headerCost;
  const items = [];
  const note = (path2, cost, isKept, reason) => items.push({ path: path2, cost, kept: isKept, reason, score: scores?.get(path2) });
  for (const p of focus) {
    if (snap.tree[p]?.kind !== "file")
      continue;
    const { imports, entries } = skeletonParts(p, readText(join3(root, p)));
    if (!imports && !entries.length) {
      note(p, 0, false, "empty-skeleton");
      continue;
    }
    const body2 = [...imports ? [`i:${imports}`] : [], ...entries.map((e) => e.sig)].join(`
`);
    const text = `${p}
${body2}`;
    const cost = estimateTokens(text) + SEP;
    if (used + cost <= budget) {
      blocks.push({ path: p, text });
      used += cost;
      note(p, cost, true, "packed");
      continue;
    }
    const room = budget - used - SEP;
    const trimmed = room >= MIN_TRIM_TOKENS ? trimByRelevance(p, entries, room, tokens) : null;
    if (trimmed) {
      const c = estimateTokens(trimmed) + SEP;
      blocks.push({ path: p, text: trimmed });
      used += c;
      note(p, c, true, "trimmed");
    } else {
      note(p, cost, false, "over-budget");
    }
  }
  let head = clipToTokens(header2, budget);
  const render2 = () => [head, ...blocks.map((b) => b.text)].filter(Boolean).join(`

`);
  let context = render2();
  while (blocks.length && estimateTokens(context) > budget) {
    const dropped = blocks.pop();
    const it = items.find((i) => i.path === dropped.path && i.kept);
    it.kept = false;
    it.reason = "over-budget";
    context = render2();
  }
  used = estimateTokens(context);
  const kept = blocks.map((b) => b.path);
  receipt.used = used;
  receipt.kept = kept;
  receipt.dropped = items.filter((i) => !i.kept).map((i) => i.path);
  receipt.items = items;
  return { context, used, kept, receipt };
}
function fullSkeletonExport(root, snap, paths, room, heading = "## full-skeleton") {
  if (room <= 0 || !paths.length)
    return "";
  const blocks = [];
  let used = estimateTokens(heading) + SEP;
  for (const p of paths) {
    if (snap.tree[p]?.kind !== "file")
      continue;
    const { imports, entries } = skeletonParts(p, readText(join3(root, p)));
    if (!imports && !entries.length)
      continue;
    const body2 = [...imports ? [`i:${imports}`] : [], ...entries.map((e) => e.sig)].join(`
`);
    const text = `${p}
${body2}`;
    const cost = estimateTokens(text) + SEP;
    if (used + cost > room)
      continue;
    blocks.push(text);
    used += cost;
  }
  return blocks.length ? `${heading}
${blocks.join(`

`)}` : "";
}

// src/snapshot/store.ts
import { readFileSync as readFileSync2, statSync as statSync2, openSync, readSync, closeSync } from "fs";

// src/snapshot/paths.ts
import { join as join4 } from "path";
var TOME_DIR = ".tome";
var SNAPSHOT_FILE = "snapshot.json";
function getTomeDir(root = process.cwd()) {
  return join4(root, TOME_DIR);
}
function getSnapshotPath(root = process.cwd()) {
  return join4(getTomeDir(root), SNAPSHOT_FILE);
}

// src/snapshot/fsutil.ts
import { writeFileSync, renameSync, readdirSync as readdirSync2, unlinkSync, mkdirSync, rmSync, statSync } from "fs";
import { join as join5, dirname, basename } from "path";
var LOCK_STALE_MS = 1e4;
var sleepCell = new Int32Array(new SharedArrayBuffer(4));
var sleep = (ms) => void Atomics.wait(sleepCell, 0, 0, ms);
var writeHook;
function writeAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data, "utf8");
  try {
    renameSync(tmp, file);
  } catch (e) {
    if (e?.code !== "EPERM" && e?.code !== "EBUSY" && e?.code !== "EEXIST")
      throw e;
    for (let i = 0;i < 20; i++) {
      try {
        renameSync(tmp, file);
        writeHook?.(file);
        return;
      } catch (e2) {
        if (e2?.code !== "EPERM" && e2?.code !== "EBUSY")
          throw e2;
        sleep(5);
      }
    }
    rmSync(file, { force: true });
    renameSync(tmp, file);
  }
  writeHook?.(file);
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM";
  }
}
function sweepStaleTmp(dir) {
  let names2 = [];
  try {
    names2 = readdirSync2(dir);
  } catch {
    return;
  }
  for (const n of names2) {
    const m = /\.(\d+)\.tmp$/.exec(n);
    if (m && Number(m[1]) !== process.pid && !alive(Number(m[1]))) {
      try {
        unlinkSync(join5(dir, n));
      } catch {}
    }
  }
}
function withLock(lockPath, fn, timeoutMs = 3000) {
  const start = Date.now();
  let held = false;
  while (!held) {
    try {
      mkdirSync(lockPath);
      held = true;
    } catch (e) {
      if (e?.code !== "EEXIST")
        throw e;
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > LOCK_STALE_MS) {
          rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch {}
      if (Date.now() - start > timeoutMs)
        break;
      sleep(2 + Math.random() * 8);
    }
  }
  try {
    return fn();
  } finally {
    if (held)
      rmSync(lockPath, { recursive: true, force: true });
  }
}

// src/snapshot/store.ts
var isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function isSnapshot(x) {
  if (!isObject(x) || typeof x.hash !== "string" || typeof x.root !== "string")
    return false;
  const st = x.stats;
  return isObject(x.tree) && isObject(x.symbols) && isObject(x.imports) && isObject(st) && typeof st.files === "number" && typeof st.symbols === "number";
}
var MAX_CACHED = 4;
var cache = new Map;
var HEAD = Buffer.alloc(1024);
var fnv = (n) => {
  let h = 2166136261;
  for (let i = 0;i < n; i++) {
    h ^= HEAD[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
function signature(file) {
  const st = statSync2(file, { bigint: true });
  const fd = openSync(file, "r");
  try {
    return `${st.mtimeNs}:${st.size}:${st.ino}:${fnv(readSync(fd, HEAD, 0, HEAD.length, 0))}`;
  } finally {
    closeSync(fd);
  }
}
function remember(file, snap) {
  cache.delete(file);
  cache.set(file, { sig: signature(file), snap });
  while (cache.size > MAX_CACHED)
    cache.delete(cache.keys().next().value);
}
function loadSnapshot(root = process.cwd()) {
  const p = getSnapshotPath(root);
  try {
    const hit = cache.get(p);
    if (hit && hit.sig === signature(p)) {
      cache.delete(p);
      cache.set(p, hit);
      return hit.snap;
    }
    const parsed = JSON.parse(readFileSync2(p, "utf8"));
    if (!isSnapshot(parsed)) {
      cache.delete(p);
      return null;
    }
    remember(p, parsed);
    return parsed;
  } catch {
    cache.delete(p);
    return null;
  }
}
function saveSnapshot(root, snap) {
  const dest = getSnapshotPath(root);
  writeAtomic(dest, JSON.stringify(snap));
  sweepStaleTmp(getTomeDir(root));
  remember(dest, snap);
}

// src/core/history.ts
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "fs";
import { join as join6 } from "path";
var HIST = "history.json";
var MAX = 12;
function sanitize(raw) {
  if (!Array.isArray(raw))
    return [];
  const out = [];
  for (const e of raw) {
    if (typeof e !== "object" || e === null || !Array.isArray(e.focus))
      continue;
    const h = e;
    out.push({
      ts: typeof h.ts === "number" ? h.ts : 0,
      snapshotHash: typeof h.snapshotHash === "string" ? h.snapshotHash : "",
      focus: h.focus.filter((f) => typeof f === "string"),
      query: typeof h.query === "string" ? h.query : undefined,
      usedTokens: typeof h.usedTokens === "number" ? h.usedTokens : undefined
    });
  }
  return out.slice(-MAX);
}
function loadHistory(root = process.cwd()) {
  const p = join6(getTomeDir(root), HIST);
  if (!existsSync2(p))
    return [];
  try {
    return sanitize(JSON.parse(readFileSync3(p, "utf8")));
  } catch {
    return [];
  }
}
function pushHistory(root, entry) {
  const dir = getTomeDir(root);
  return withLock(join6(dir, "history.lock"), () => {
    const next = [...loadHistory(root), entry].slice(-MAX);
    writeAtomic(join6(dir, HIST), JSON.stringify(next));
    return next;
  });
}
function exportGoals(root = process.cwd()) {
  const seen = new Set;
  const out = [];
  for (const h of loadHistory(root).slice().reverse()) {
    const q = h.query?.trim();
    if (!q || seen.has(q))
      continue;
    seen.add(q);
    out.push(q);
  }
  return out;
}
function recentFocusPaths(root, n = 3) {
  const set = new Set;
  for (const h of loadHistory(root).slice(-n))
    for (const f of h.focus)
      set.add(f);
  return [...set];
}
function recordFromPosition(root, pos, query, usedTokens) {
  pushHistory(root, {
    ts: Date.now(),
    snapshotHash: pos.snapshotHash,
    focus: pos.focus,
    query,
    usedTokens
  });
}

// src/core/delta.ts
function sinceLastPosition(root = process.cwd(), gd = gitDelta(root)) {
  const last = loadHistory(root).at(-1);
  return {
    dirty: gd.changed || [],
    recentCommits: gitLogPaths(root, 10),
    lastFocus: last?.focus || [],
    lastQuery: last?.query,
    ageMs: last ? Date.now() - last.ts : undefined
  };
}
function deltaLine(root, gd = gitDelta(root)) {
  const last = loadHistory(root).at(-1);
  const parts = [];
  if (gd.changed.length)
    parts.push(`dirty:${gd.changed.slice(0, 5).join(",")}`);
  if (last?.focus.length)
    parts.push(`prev:${last.focus.slice(0, 4).join(",")}`);
  if (last?.query)
    parts.push(`q:${last.query.slice(0, 24)}`);
  return parts.length ? `since ${parts.join(" ")}` : "";
}

// src/core/focus.ts
function fallbackFiles(snap, exclude) {
  return Object.keys(snap.tree).filter((p) => snap.tree[p].kind === "file" && !exclude.has(p)).slice(0, 6);
}
function materialize(root, req = {}) {
  const snap = loadSnapshot(root);
  if (!snap)
    return null;
  const budget = normalizeBudget(req.maxTokens, DEFAULT_BUDGET);
  const seed = [...req.paths || [], ...recentFocusPaths(root, 3)];
  const exclude = new Set(req.exclude);
  const ranked = rankScored(snap, req.query || "", seed, gitLogPaths(root, 15), 10, exclude);
  const scores = new Map(ranked.map((r) => [r.path, r.score]));
  const focus = ranked.length ? ranked.map((r) => r.path) : fallbackFiles(snap, exclude);
  const gd = gitDelta(root);
  const header2 = [
    `tome:${snap.hash.slice(0, 8)}`,
    `f:${snap.stats.files}`,
    `s:${snap.stats.symbols}`,
    gd.available ? `g:${gd.head}${gd.changed.length ? `+${gd.changed.length}` : ""}` : "",
    deltaLine(root, gd)
  ].filter(Boolean).join(" ");
  const { context, used, kept, receipt } = packContext(root, snap, focus, budget, header2, req.query, scores);
  let finalCtx = context;
  let finalUsed = used;
  if (gd.available && gd.changed.length) {
    const candidate = `${context}
\u0394${gd.changed.slice(0, 6).join(",")}`;
    const cost = estimateTokens(candidate);
    if (cost <= budget) {
      finalCtx = candidate;
      finalUsed = cost;
      receipt.used = cost;
    }
  }
  const pos = createPosition(snap, kept, Math.max(0, budget - finalUsed));
  if (gd.changed.length)
    pos.delta = gd.changed.slice(0, 12);
  if (req.record !== false)
    recordFromPosition(root, pos, req.query, finalUsed);
  return { position: pos, context: finalCtx, usedTokens: finalUsed, receipt };
}
function positionString(root) {
  const snap = loadSnapshot(root);
  if (!snap)
    return "tome:not-ready";
  const lastFocus = loadHistory(root).at(-1)?.focus ?? [];
  const pos = createPosition(snap, lastFocus.filter((p) => snap.tree[p]));
  const gd = gitDelta(root);
  if (gd.changed.length)
    pos.delta = gd.changed.slice(0, 8);
  return serializePosition(pos);
}
function materializeWithReceipt(root, req = {}) {
  const mat = materialize(root, req);
  if (!mat)
    return null;
  return { mat, receiptText: formatReceipt(mat.receipt) };
}
// src/core/slice.ts
import { readFileSync as readFileSync4, statSync as statSync3, existsSync as existsSync3, realpathSync } from "fs";
import { resolve, relative, isAbsolute } from "path";

// src/edit/ack.ts
import { createHash } from "crypto";
var hashText = (s) => createHash("sha1").update(s).digest("hex").slice(0, 8);

// src/core/slice.ts
function symbolCandidates(syms, ref) {
  const exact = syms.filter((s) => s.name === ref);
  if (exact.length)
    return exact;
  const m = /^(.*)#(\d+)$/.exec(ref);
  if (!m)
    return syms.filter((s) => s.name.endsWith(`.${ref}`));
  const group = syms.filter((s) => s.name === m[1] || s.name.startsWith(`${m[1]}#`)).sort((a, b) => a.start - b.start);
  const one = group[Number(m[2]) - 1];
  return one ? [one] : [];
}
var FALLBACK_LINES = 80;
function isFile(p) {
  try {
    return statSync3(p).isFile();
  } catch {
    return false;
  }
}
function fail(text, path2) {
  return { ok: false, text, used: 0, path: path2 };
}
function clip(header2, lines2, maxTokens) {
  const out = [header2];
  let used = estimateTokens(header2 + `
`);
  for (const line of lines2) {
    const cost = estimateTokens(line + `
`);
    if (used + cost > maxTokens) {
      if (out.length === 1)
        out.push(line.slice(0, Math.max(0, (maxTokens - used) * 4)));
      break;
    }
    out.push(line);
    used += cost;
  }
  const text = out.join(`
`);
  return { text, used: Math.min(estimateTokens(text), maxTokens) };
}
function sliceSymbol(root, ref, maxTokens = 400) {
  if (!existsSync3(getSnapshotPath(root)))
    return fail("not-ready");
  if (ref.includes("\x00"))
    return fail("invalid-path");
  let path2 = ref;
  let name;
  const i = ref.lastIndexOf(":");
  if (i > 0 && !isFile(resolve(root, ref))) {
    path2 = ref.slice(0, i);
    name = ref.slice(i + 1);
  }
  const abs = resolve(root, path2);
  const rel = relative(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute(rel))
    return fail("outside-root", path2);
  try {
    const real = relative(realpathSync(root), realpathSync(abs));
    if (real.startsWith("..") || isAbsolute(real))
      return fail("outside-root", path2);
  } catch {
    return fail("missing-file", path2);
  }
  let content;
  try {
    if (!statSync3(abs).isFile())
      return fail("not-a-file", path2);
    content = readFileSync4(abs, "utf8");
  } catch {
    return fail("missing-file", path2);
  }
  const lines2 = content.split(`
`);
  const syms = extractSymbolsFor(path2, content);
  const target = name ? symbolCandidates(syms, name)[0] : syms[0];
  if (name && !target)
    return fail(`symbol-not-found: ${name}`, path2);
  if (!target) {
    const r2 = clip(`### ${path2}`, lines2.slice(0, FALLBACK_LINES), maxTokens);
    return { ok: true, ...r2, path: path2 };
  }
  const body2 = lines2.slice(target.start - 1, target.end);
  const r = clip(`### ${path2}:${target.name}`, body2, maxTokens);
  return { ok: true, ...r, path: path2, name: target.name, hash: hashText(body2.join(`
`)) };
}
// src/snapshot/detect.ts
import { existsSync as existsSync4 } from "fs";
function detect(root = process.cwd()) {
  const snap = loadSnapshot(root);
  if (!snap) {
    const missing = !existsSync4(getSnapshotPath(root));
    return {
      ready: false,
      root,
      message: missing ? "Tome not initialized. Run `tome init` or call init()." : "Corrupt .tome/snapshot.json. Re-run `tome init --force`."
    };
  }
  return {
    ready: true,
    root,
    snapshotHash: snap.hash,
    ageMs: Date.now() - (snap.created || 0),
    message: `Ready. Snapshot ${snap.hash.slice(0, 8)}\u2026 (${snap.stats?.files ?? 0} files)`
  };
}

// src/snapshot/build.ts
import { readdirSync as readdirSync3 } from "fs";
import { join as join7 } from "path";

// src/extract/docs.ts
var MAX_CHARS = 480;
var MAX_HEADER_SCAN = 40;
var COMMENT = /^\s*(?:\/\*+|\*\/?|\/\/+!?|#+(?!!)|--|;;+|r?"""|r?'''|<!--)\s?/;
function clean(line) {
  return line.replace(COMMENT, "").replace(/(\*\/|"""|'''|-->)\s*$/, "").trim();
}
var isComment = (line) => COMMENT.test(line) && !/^\s*#\s*(include|define|if|endif|pragma)\b/.test(line);
function blockAt(lines2, i) {
  const out = [];
  for (let j = i;j < lines2.length && j < i + 4; j++) {
    const t = clean(lines2[j]);
    if (!t && out.length)
      break;
    if (t)
      out.push(t);
    if (/(\*\/|"""|'''|-->)\s*$/.test(lines2[j]) && j > i)
      break;
  }
  return out.join(" ");
}
function pyDoc(lines2, start) {
  for (let j = start - 1;j < Math.min(lines2.length, start + 8); j++) {
    if (!/:\s*(#.*)?$/.test(lines2[j]))
      continue;
    const next = lines2.slice(j + 1, j + 3).findIndex((l) => /^\s*[rRuU]?("""|''')/.test(l));
    return next < 0 ? "" : blockAt(lines2, j + 1 + next);
  }
  return "";
}
function above(lines2, start) {
  let j = start - 2;
  while (j >= 0 && /^\s*(@|#\[)/.test(lines2[j]))
    j--;
  let top = j;
  while (top >= 0 && isComment(lines2[top]))
    top--;
  return top < j ? blockAt(lines2, top + 1) : "";
}
function fileSummary(path2, content, symbols) {
  const lines2 = content.split(`
`, 4000);
  const py = /\.pyi?$/.test(path2);
  const parts = [];
  let i = 0;
  while (i < Math.min(lines2.length, MAX_HEADER_SCAN) && (!lines2[i].trim() || /^#!|^\s*(#|\/\/)\s*-\*-|^\s*(import|from|package|use|<\?php)\b/.test(lines2[i])))
    i++;
  if (i < MAX_HEADER_SCAN && (isComment(lines2[i] ?? "") || py && /^\s*[rR]?("""|''')/.test(lines2[i] ?? "")))
    parts.push(blockAt(lines2, i));
  for (const s of symbols) {
    if (s.kind === "method" || parts.join(" ").length > MAX_CHARS)
      continue;
    const d = py ? pyDoc(lines2, s.start) : above(lines2, s.start);
    if (d)
      parts.push(d.slice(0, 120));
  }
  return parts.join(" ").replace(/\s+/g, " ").slice(0, MAX_CHARS);
}

// src/snapshot/hash.ts
var textEncoder = new TextEncoder;
async function hashString(input) {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", textEncoder.encode(input));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
  }
  let h = 0;
  for (let i = 0;i < input.length; i++) {
    h = Math.imul(31, h) + input.charCodeAt(i) | 0;
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
async function hashFile(content) {
  const str = typeof content === "string" ? content : new TextDecoder().decode(content);
  return hashString(str);
}

// src/snapshot/tree.ts
function wireChildren(tree) {
  const kids = new Map;
  for (const p of Object.keys(tree)) {
    const i = p.lastIndexOf("/");
    const parent2 = i < 0 ? "" : p.slice(0, i);
    const list = kids.get(parent2) ?? [];
    list.push(p);
    kids.set(parent2, list);
  }
  for (const p of Object.keys(tree)) {
    if (tree[p].kind === "dir")
      tree[p].children = kids.get(p) ?? [];
  }
}
function symbolsByPath(snap) {
  const out = new Map;
  for (const [key, sym] of Object.entries(snap?.symbols ?? {})) {
    const list = out.get(sym.path) ?? [];
    list.push([key, sym]);
    out.set(sym.path, list);
  }
  return out;
}

// src/snapshot/build.ts
var MAX_SOURCE_BYTES = 2 * 1024 * 1024;
var looksBinary = (text) => text.slice(0, 8000).includes("\x00");
var MAX_PROJ = 32;
function projectModules(root, tree) {
  const out = {}, dirs = new Set([""]);
  for (const p of Object.keys(tree))
    if (p.endsWith(".cs"))
      for (let d = p.slice(0, p.lastIndexOf("/"));d; d = d.slice(0, d.lastIndexOf("/")))
        dirs.add(d);
  const cs = [];
  for (const d of [...dirs].sort()) {
    try {
      for (const e of readdirSync3(join7(root, d), { withFileTypes: true }))
        if (e.isFile() && e.name.endsWith(".csproj"))
          cs.push([d, e.name]);
    } catch {}
    if (cs.length >= MAX_PROJ)
      break;
  }
  for (const [d, name] of cs.slice(0, MAX_PROJ)) {
    const text = tryReadText(join7(root, d, name))?.slice(0, 65536) ?? "";
    for (const m of text.matchAll(/<(RootNamespace|AssemblyName)>([^<]+)<\/\1>/g)) {
      const k = "cs:" + m[2].trim().toLowerCase();
      if (k.length > 3 && !out[k])
        out[k] = d;
    }
  }
  const sw = tryReadText(join7(root, "Package.swift"))?.slice(0, 65536) ?? "";
  for (const m of sw.matchAll(/\.target\s*\(\s*name:\s*"([^"]+)"([\s\S]{0,200}?)\)/g)) {
    const p = /path:\s*"([^"]+)"/.exec(m[2])?.[1] ?? `Sources/${m[1]}`;
    out["swift:" + m[1].toLowerCase()] = p.replace(/^\.\//, "");
  }
  return { modules: out, files: [...cs.map(([d, n]) => [d, n].filter(Boolean).join("/")), ...sw ? ["Package.swift"] : []] };
}
var SNAPSHOT_SCHEMA = 11;
function isCurrent(snap) {
  return !!snap && snap.schema === SNAPSHOT_SCHEMA;
}
async function buildSnapshot(root, prev) {
  const old = isCurrent(prev) ? prev : undefined;
  const oldSyms = symbolsByPath(old);
  const tree = {};
  const symbols = {};
  const imports = {};
  const docs = {};
  const fileHashes = [];
  const changed = [];
  const seen = new Set;
  let bytes = 0;
  const carry = (rel) => {
    for (const [key, sym] of oldSyms.get(rel) ?? [])
      symbols[key] = sym;
    imports[rel] = old?.imports[rel] ?? [];
    if (old?.docs?.[rel])
      docs[rel] = old.docs[rel];
  };
  for (const e of walk(root)) {
    seen.add(e.rel);
    const before = old?.tree[e.rel];
    if (e.isDir) {
      tree[e.rel] = { path: e.rel, kind: "dir", hash: "", size: 0, mtime: e.mtime, children: [] };
      if (!before)
        changed.push(e.rel);
      continue;
    }
    bytes += e.size;
    if (before?.kind === "file" && before.mtime === e.mtime && before.ctime === e.ctime && before.size === e.size) {
      tree[e.rel] = { ...before };
      fileHashes.push(before.hash);
      carry(e.rel);
      continue;
    }
    if (e.size > MAX_SOURCE_BYTES) {
      const hash2 = await hashString(`large:${e.size}:${e.mtime}`);
      fileHashes.push(hash2);
      tree[e.rel] = { path: e.rel, kind: "file", hash: hash2, size: e.size, mtime: e.mtime, ctime: e.ctime };
      imports[e.rel] = [];
      if (before?.hash !== hash2)
        changed.push(e.rel);
      continue;
    }
    const content = tryReadText(e.abs);
    if (content === null) {
      bytes -= e.size;
      continue;
    }
    const hash = await hashFile(content);
    fileHashes.push(hash);
    tree[e.rel] = { path: e.rel, kind: "file", hash, size: e.size, mtime: e.mtime, ctime: e.ctime };
    if (before?.kind === "file" && before.hash === hash) {
      carry(e.rel);
      continue;
    }
    changed.push(e.rel);
    if (!isCode(e.rel) || looksBinary(content)) {
      imports[e.rel] = [];
      continue;
    }
    const syms = extractSymbolsFor(e.rel, content);
    for (const s of syms)
      symbols[`${e.rel}:${s.name}`] = s;
    imports[e.rel] = extractImportsFor(e.rel, content);
    const doc = fileSummary(e.rel, content, syms);
    if (doc)
      docs[e.rel] = doc;
  }
  for (const [p, node] of Object.entries(old?.tree ?? {})) {
    if (node.kind === "file" && !seen.has(p))
      changed.push(`${p} (deleted)`);
  }
  const proj = projectModules(root, tree);
  if (old && JSON.stringify(proj.modules) !== JSON.stringify(old.projectModules ?? {}))
    changed.push(...proj.files);
  wireChildren(tree);
  const snap = {
    root,
    created: Date.now(),
    hash: await hashString(fileHashes.sort().join("|")),
    schema: SNAPSHOT_SCHEMA,
    tree,
    symbols,
    imports,
    docs,
    projectModules: proj.modules,
    stats: { files: fileHashes.length, symbols: Object.keys(symbols).length, bytes }
  };
  return { snap, changed };
}

// src/snapshot/housekeeping.ts
import { writeFileSync as writeFileSync2, existsSync as existsSync5, readFileSync as readFileSync5, appendFileSync } from "fs";
import { join as join8 } from "path";
function writeHumanSummary(root, snap) {
  const top = Object.keys(snap.tree).filter((k) => !k.includes("/")).slice(0, 40).map((k) => `- ${k}${snap.tree[k].kind === "dir" ? "/" : ""}`);
  const lines2 = [
    `# Tome Snapshot`,
    `Root: ${root}`,
    `Hash: ${snap.hash}`,
    `Files: ${snap.stats.files}`,
    `Symbols: ${snap.stats.symbols}`,
    `Bytes: ${snap.stats.bytes}`,
    ``,
    `## Top-level`,
    ...top
  ];
  writeFileSync2(join8(getTomeDir(root), "SUMMARY.md"), lines2.join(`
`), "utf8");
}
function ensureGitignore(root) {
  const gi = join8(root, ".gitignore");
  if (!existsSync5(gi))
    return;
  if (readFileSync5(gi, "utf8").includes(".tome"))
    return;
  appendFileSync(gi, `
# Tome LLM context index
.tome/
`, "utf8");
}
function afterWrite(root, snap, human) {
  if (human)
    writeHumanSummary(root, snap);
  ensureGitignore(root);
}

// src/snapshot/init.ts
async function init(opts = {}) {
  const root = opts.root ?? process.cwd();
  const existing = loadSnapshot(root);
  if (isCurrent(existing) && !opts.force)
    return existing;
  const { snap } = await buildSnapshot(root);
  saveSnapshot(root, snap);
  afterWrite(root, snap, opts.human);
  return snap;
}

// src/snapshot/update.ts
async function update(opts = {}) {
  const root = opts.root ?? process.cwd();
  const prev = opts.force ? null : loadSnapshot(root);
  const usable = isCurrent(prev) ? prev : undefined;
  const built = await buildSnapshot(root, usable);
  const { changed } = built;
  const snap = usable && changed.length === 0 ? usable : built.snap;
  if (snap === built.snap)
    saveSnapshot(root, snap);
  if (snap === built.snap || opts.human)
    afterWrite(root, snap, opts.human);
  if (usable) {
    for (const c of gitDelta(root).changed) {
      if (!changed.includes(c))
        changed.push(c);
    }
  }
  return { snap, changed, mode: usable ? "incremental" : "full" };
}

// src/core/workspace.ts
function detectMany(roots) {
  return roots.map((r) => detect(r));
}
async function initMany(roots, opts = {}) {
  const out = [];
  for (const r of roots)
    out.push(await init({ ...opts, root: r }));
  return out;
}
async function updateMany(roots, opts = {}) {
  const out = [];
  for (const r of roots)
    out.push(await update({ ...opts, root: r }));
  return out;
}
function materializeMulti(roots, req = {}) {
  let best = null;
  let bestScore = -1;
  for (const root of roots) {
    const mat = materialize(root, { ...req, record: false });
    if (!mat)
      continue;
    const score = mat.receipt.items.reduce((n, i) => n + (i.kept ? i.score ?? 0 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = { root, mat };
    }
  }
  if (!best)
    return null;
  recordFromPosition(best.root, best.mat.position, req.query, best.mat.usedTokens);
  return best.mat;
}
export {
  updateMany,
  symbolCandidates,
  sliceSymbol,
  sinceLastPosition,
  serializePosition,
  recordFromPosition,
  recentFocusPaths,
  rankScored,
  rankPaths,
  pushHistory,
  positionString,
  parsePosition,
  packContext,
  normalizeBudget,
  materializeWithReceipt,
  materializeMulti,
  materialize,
  makeTiebreak,
  loadHistory,
  initMany,
  fullSkeletonExport,
  formatReceipt,
  exportGoals,
  estimateTokens,
  emptyReceipt,
  detectMany,
  deltaLine,
  createPosition,
  clipToTokens,
  DEFAULT_BUDGET
};
