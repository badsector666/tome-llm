#!/usr/bin/env bun
var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};
var __esm = (fn, res) => () => (fn && (res = fn(fn = 0)), res);

// src/version.ts
var VERSION = "1.7.0";

// src/snapshot/paths.ts
import { join } from "path";
function getTomeDir(root = process.cwd()) {
  return join(root, TOME_DIR);
}
function getSnapshotPath(root = process.cwd()) {
  return join(getTomeDir(root), SNAPSHOT_FILE);
}
var TOME_DIR = ".tome", SNAPSHOT_FILE = "snapshot.json";
var init_paths = () => {};

// src/snapshot/fsutil.ts
import { writeFileSync, renameSync, readdirSync, unlinkSync, mkdirSync, rmSync, statSync } from "fs";
import { join as join2, dirname, basename } from "path";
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
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    const m = /\.(\d+)\.tmp$/.exec(n);
    if (m && Number(m[1]) !== process.pid && !alive(Number(m[1]))) {
      try {
        unlinkSync(join2(dir, n));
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
var LOCK_STALE_MS = 1e4, sleepCell, sleep = (ms) => void Atomics.wait(sleepCell, 0, 0, ms), writeHook;
var init_fsutil = __esm(() => {
  sleepCell = new Int32Array(new SharedArrayBuffer(4));
});

// src/snapshot/store.ts
import { readFileSync, statSync as statSync2, openSync, readSync, closeSync } from "fs";
function isSnapshot(x) {
  if (!isObject(x) || typeof x.hash !== "string" || typeof x.root !== "string")
    return false;
  const st = x.stats;
  return isObject(x.tree) && isObject(x.symbols) && isObject(x.imports) && isObject(st) && typeof st.files === "number" && typeof st.symbols === "number";
}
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
    const parsed = JSON.parse(readFileSync(p, "utf8"));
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
var isObject = (x) => typeof x === "object" && x !== null && !Array.isArray(x), MAX_CACHED = 4, cache, HEAD, fnv = (n) => {
  let h = 2166136261;
  for (let i = 0;i < n; i++) {
    h ^= HEAD[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
var init_store = __esm(() => {
  init_paths();
  init_fsutil();
  cache = new Map;
  HEAD = Buffer.alloc(1024);
});

// src/snapshot/detect.ts
import { existsSync } from "fs";
function detect(root = process.cwd()) {
  const snap = loadSnapshot(root);
  if (!snap) {
    const missing = !existsSync(getSnapshotPath(root));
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
var init_detect = __esm(() => {
  init_paths();
  init_store();
});

// src/adapters/git.ts
import { execFileSync } from "child_process";
import { existsSync as existsSync2 } from "fs";
import { join as join3 } from "path";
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
  if (!existsSync2(join3(root, ".git"))) {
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
function gitLogPaths(root, n = 20) {
  if (!existsSync2(join3(root, ".git")))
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
var BULK_COMMIT_FILES = 30;
var init_git = () => {};

// src/extract/mask.ts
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
var REGEX_AFTER, REGEX_KEYWORDS, IDENT, REGEX_MAX_LEN = 2000, REGEX_MAX_MISSES = 32;
var init_mask = __esm(() => {
  REGEX_AFTER = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
  REGEX_KEYWORDS = new Set(["return", "typeof", "case", "void", "delete", "in", "of", "yield", "await"]);
  IDENT = /[\w$]/;
});

// src/extract/patterns.ts
var IMPORT_SIDE_EFFECT, IMPORT_FROM, REQUIRE_RE, ID = "[\\w$]+", FN_START, FN_EXPR, ARROW_START, ARROW_BARE, ARROW_TAIL, CLASS_RE, TYPE_RE, CONST_RE, SETTER, MODS = "(?:(?:public|private|protected|static|async|override|readonly|abstract|declare|get|set)\\s+)*", MEMBER, MEMBER_ARROW, OBJ_OWNER, OBJ_METHOD, OBJ_PROP, OBJ_PROP_BARE, EXPORT_FN, EXPORT_CLASS;
var init_patterns = __esm(() => {
  IMPORT_SIDE_EFFECT = /\bimport\s*['"]([^'"\n]+)['"]/g;
  IMPORT_FROM = /\b(?:import|export)\b[^'"`;(=]{0,1200}?\bfrom\s*['"]([^'"\n]+)['"]/g;
  REQUIRE_RE = /\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  FN_START = new RegExp(`\\bfunction\\s*\\*?\\s*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
  FN_EXPR = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^=]+)?=\\s*(?:async\\s+)?function\\b\\s*\\*?\\s*(?:${ID})?\\s*(?:<[^()]*>)?\\s*\\(`);
  ARROW_START = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s*)?(?:<[^()]*>\\s*)?\\(`);
  ARROW_BARE = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s+)?(${ID})\\s*=>`);
  ARROW_TAIL = /^\s*(?::[^=]*)?=>/;
  CLASS_RE = new RegExp(`\\bclass\\s+(?!extends\\b)(${ID})|\\bclass\\s*(?:extends\\b[^{]*)?\\{`);
  TYPE_RE = new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:const\\s+)?(?:type|interface|enum)\\s+(${ID})`);
  CONST_RE = new RegExp(`^export\\s+(?:const|let|var)\\s+(${ID})`);
  SETTER = /^\s*(?:(?:public|private|protected|static|override|abstract|declare)\s+)*set\s+[#\w$]+\s*\(/;
  MEMBER = new RegExp(`^\\s*${MODS}\\*?\\s*([#A-Za-z_$][\\w$]*)\\s*(?:<[^()]*>)?\\s*\\(`);
  MEMBER_ARROW = new RegExp(`^\\s*${MODS}([#A-Za-z_$][\\w$]*)\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(\\(|${ID})`);
  OBJ_OWNER = /(?:^|[;{}\s])(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]*)?=\s*$|(?:exports|module\.exports)\.([\w$]+)\s*=\s*$|^\s*=\s*$|(?:module\.)?exports\s*=\s*$|export\s+default\s*$|([\w$]+)\s*:\s*$/;
  OBJ_METHOD = new RegExp(`^\\s*(?:(?:get|set|async)\\s+|\\*\\s*)*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
  OBJ_PROP = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?\\(`);
  OBJ_PROP_BARE = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(${ID})\\s*=>`);
  EXPORT_FN = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?(?:\\(|(${ID})\\s*=>)`);
  EXPORT_CLASS = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?class\\b`);
});

// src/extract/range.ts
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
var MAX_LINES = 4000, CONT_END, CONT_START, workFor = (contentLength) => ({ left: Math.max(2000000, contentLength * 16) });
var init_range = __esm(() => {
  CONT_END = /(?:[,+\-*/%&|^?:=<>.]|=>)\s*$/;
  CONT_START = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/;
});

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
var init_symbols = __esm(() => {
  init_mask();
  init_patterns();
  init_range();
});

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
var OPEN, CLOSE, HEADER_AT_COL0;
var init_py_mask = __esm(() => {
  OPEN = new Set([..."([{"]);
  CLOSE = new Set([..."}])"]);
  HEADER_AT_COL0 = /^(?:async\s+def|def|class)\s/;
});

// src/extract/py-symbols.ts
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
var DEF, CLASS, CHAIN, CONST_NAME, ANNOTATION, collapse = (s) => s.replace(/\s+/g, " ").trim();
var init_py_symbols = __esm(() => {
  init_py_mask();
  init_range();
  DEF = /^(async\s+)?def\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?\(/;
  CLASS = /^class\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?/;
  CHAIN = /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*/;
  CONST_NAME = /^[A-Z][A-Z0-9_]*$/;
  ANNOTATION = /^\s*(->[^:]*)?:/;
});

// src/extract/py-imports.ts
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
var MAX_NAMES = 24, MAX_SPECS = 60, names = (list) => list.replace(/[()]/g, " ").split(",").map((n) => n.trim().split(/\s+as\s+/)[0].trim()).filter((n) => /^[A-Za-z_]\w*$/.test(n)).slice(0, MAX_NAMES), parent = (dir) => dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
var init_py_imports = __esm(() => {
  init_py_mask();
});

// src/extract/gen/join.ts
function joinPlace(line, nxt, matchLen, name) {
  const lead = nxt.length - nxt.trimStart().length;
  const spills = matchLen > line.length + 1;
  return { spills, nameOnFirst: !name || (line + " " + nxt.trimStart()).lastIndexOf(name, matchLen) <= line.length, col: spills ? matchLen - line.length - 1 + lead : matchLen };
}

// src/extract/gen/ifdef.ts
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
var DIRECTIVE, delta = (m, lo, hi) => {
  let d = 0;
  for (let i = lo;i < hi; i++)
    for (const ch of m[i])
      d += ch === "{" ? 1 : ch === "}" ? -1 : 0;
  return d;
}, k0 = (e, endif, g, s) => s === g.branches[g.branches.length - 1] ? endif : e;
var init_ifdef = __esm(() => {
  DIRECTIVE = /^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b/;
});

// src/extract/gen/header.ts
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
var CONT_END2, CONT_START2, MAX_LINES2 = 4000, nextCode2 = (m, from, hi) => {
  for (let i = from;i <= hi; i++)
    if (m[i].trim())
      return m[i];
  return null;
};
var init_header = __esm(() => {
  CONT_END2 = /(?:[,+\-*/%&|^?:=<>.\\]|=>|\b(?:new|return|throw|instanceof|extends|implements))\s*$/;
  CONT_START2 = /^\s*(?:[{.?:|&+\-*/%=,]|\?\?)/;
});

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
var MAX_SIG = 120, attr = (line) => /^\s*#!?\[/.test(line), exprEnd = (m, from, h, hi, work) => {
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
var init_scan = __esm(() => {
  init_ifdef();
  init_header();
});

// src/extract/gen/go.ts
var IDENTS = (s) => s.split(",").map((x) => x.trim()).filter((x) => /^[A-Za-z_]\w*$/.test(x)), GROUP_ITEM = "(?:[A-Za-z_]\\w*)", rules, goSpec;
var init_go = __esm(() => {
  rules = [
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
  goSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ["`"] },
    rules
  };
});

// src/extract/gen/rust.ts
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
var VIS = "(?:pub(?:\\([^)]*\\))?\\s+)?", FN, rules2, rustSpec;
var init_rust = __esm(() => {
  FN = new RegExp(`^\\s*${VIS}(?:default\\s+)?(?:const\\s+)?(?:async\\s+)?(?:unsafe\\s+)?(?:extern(?:\\s+"[^"]*")?\\s+)?fn\\s+(\\w+)`);
  rules2 = [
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
  rustSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: "'", charLit: true, multi: ['br##"', 'br#"', 'br"', 'r##"', 'r#"', 'r"', '"'], multiClose: { 'r"': '"', 'br"': '"', 'r##"': '"##', 'r#"': '"#', 'br##"': '"##', 'br#"': '"#' } },
    rules: rules2,
    cont: /^\s*where\b/
  };
});

// src/extract/gen/java.ts
var MOD = "(?:(?:public|protected|private|abstract|static|final|sealed|non-sealed|strictfp|native|synchronized|default|transient|volatile)\\s+)*", ANN = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*", GEN = "(?:<.*?>\\s+)?", TYPE = "[\\w.$]+(?:<[^()=;]*>)?(?:\\s*\\[\\s*\\])*", NOT_METHOD, body = (kw) => kw === "enum" ? "enum" : kw.endsWith("interface") ? "iface" : "type", rules3, ifaceField, javaSpec;
var init_java = __esm(() => {
  NOT_METHOD = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "synchronized", "super", "this", "try"]);
  rules3 = [
    { ctx: ["top", "type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}(class|interface|enum|record|@interface)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: body(m[1]) }) },
    { ctx: ["type", "iface", "enum"], re: new RegExp(`^\\s*${ANN}${MOD}${GEN}(?:${TYPE}\\s+)?([A-Za-z_$][\\w$]*)\\s*\\(`), make: (m) => NOT_METHOD.has(m[1]) ? null : { name: m[1], kind: "fn" } },
    {
      ctx: ["type", "iface", "enum"],
      re: new RegExp(`^\\s*${ANN}(${MOD})${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
      make: (m) => /\bstatic\b/.test(m[1]) && /\bfinal\b/.test(m[1]) ? { name: m[2], kind: "const", declarators: true } : null
    }
  ];
  ifaceField = {
    ctx: ["iface"],
    re: new RegExp(`^\\s*${ANN}${MOD}${GEN}${TYPE}\\s+([A-Za-z_$][\\w$]*)(?=\\s*(?:=|;|,|\\[|$))`),
    make: (m) => ({ name: m[1], kind: "const", declarators: true })
  };
  javaSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ['"""'] },
    rules: [rules3[0], rules3[1], rules3[2], ifaceField],
    skip: /^\s*@(?!interface\b)[\w.]+(?:\([^()]*\))?\s*$|^\s*@(?!interface\b)[\w.]+\([^)]*$/,
    cont: /^\s*(?:throws|implements|extends|permits)\b/,
    join: true,
    enumCtx: "enum"
  };
});

// src/extract/gen/php.ts
var ATTR = "(?:#\\[[^\\]]*\\]\\s*)*", MOD2 = "(?:(?:public|protected|private|static|final|abstract|readonly|var)\\s+)*", BODY, rules4, phpSpec;
var init_php = __esm(() => {
  BODY = ["type", "penum"];
  rules4 = [
    { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
    { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}(?:(?:abstract|final|readonly)\\s+)*(class|interface|trait|enum)\\s+(\\w+)`), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "penum" : "type" }) },
    { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD2}function\\s+&?\\s*(\\w+)\\s*\\(`), make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: ["top", ...BODY], re: new RegExp(`^\\s*${ATTR}${MOD2}const\\s+(?:[\\w?|\\\\]+\\s+)?(\\w+)\\s*=`), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
    { ctx: ["penum"], re: /^\s*case\s+(\w+)/, make: (m) => ({ name: m[1], kind: "const" }) }
  ];
  phpSpec = {
    mask: { line: ["//", "#"], notComment: ["#["], block: [["/*", "*/"]], quotes: "", multi: ['"', "'"], heredoc: /<<<\s*(['"]?)([A-Za-z_]\w*)\1/ },
    rules: rules4,
    join: true
  };
});

// src/extract/gen/c.ts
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
var SCOPE, NOT_FN, TPL = "(?:template\\s*<.*?>\\s*)?(?:(?:static|extern|const|volatile|inline)\\s+)*", STRIP, lastIdent = (s) => {
  const t = s.replace(STRIP, " ").replace(/<.*$/, "").replace(/::/g, "\x01").split(/[:{]/)[0].replace(/\u0001/g, "::").trim().split(/\s+/).map((x) => x.split("::").pop()).filter((x) => x !== "final" && /^[A-Za-z_]\w*$/.test(x));
  return t.length ? t[t.length - 1] : null;
}, FN_HEAD, rules5, cSpec;
var init_c = __esm(() => {
  SCOPE = ["top", "type"];
  NOT_FN = new Set(["if", "for", "while", "switch", "return", "else", "do", "case", "sizeof", "typedef", "using", "namespace", "goto", "throw", "new", "delete", "catch", "try", "defined", "static_assert", "co_return", "co_await", "template"]);
  STRIP = /__attribute__\s*\(\(.*?\)\)|\[\[.*?\]\]|alignas\s*\([^)]*\)|__declspec\s*\([^)]*\)/g;
  FN_HEAD = new RegExp(`^\\s*${TPL}([A-Za-z_~](?:operator\\s*[^\\w\\s(]+|[^(){};=#])*?)\\s*\\(`);
  rules5 = [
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
  cSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], quotes: `"'` },
    rules: rules5,
    blank: STRIP,
    skip: /^\s*(?:#\s*(?!define\b)\w*|(?:public|private|protected|signals|slots)\s*:\s*$|template\s*<.*>\s*$|(?:__attribute__\s*\(\(.*\)\)|\[\[.*\]\])\s*$)/,
    join: true,
    ifdef: true,
    enumCtx: "enum"
  };
});

// src/extract/gen/csharp.ts
var MOD3 = "(?:(?:public|private|protected|internal|static|abstract|sealed|partial|unsafe|readonly|ref|new|file|virtual|override|async|extern|required|const|volatile)\\s+)*", ATTR2 = "(?:\\[[^\\]]*\\]\\s*)*", TYPE2 = "[\\w.]+(?:<[^()=;]*>)?\\??(?:\\[[,\\s]*\\])*", NOT_MEMBER, NAME = "(operator\\s*[^\\w\\s(]+|(?:[A-Za-z_][\\w<>]*\\.)*[A-Za-z_]\\w*)", member = (re) => new RegExp(`^\\s*${ATTR2}${MOD3}${re}`), rules6, csharpSpec;
var init_csharp = __esm(() => {
  NOT_MEMBER = new Set(["if", "for", "foreach", "while", "switch", "catch", "return", "new", "throw", "else", "using", "lock", "fixed", "base", "this", "get", "set", "add", "remove", "init", "yield", "await"]);
  rules6 = [
    { ctx: ["top"], re: /^\s*namespace\b/, make: () => ({ open: "top" }) },
    { ctx: ["top", "type"], re: member("(?:delegate\\s+\\S+\\s+)(\\w+)\\s*(?:<[^>]*>)?\\s*\\("), make: (m) => ({ name: m[1], kind: "type" }) },
    { ctx: ["top", "type"], re: member("(class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
    { ctx: ["type"], re: new RegExp(`^\\s*${ATTR2}(${MOD3})(?:${TYPE2}\\s+)${NAME}\\s*(?:=|;|,)`), make: (m) => /\bconst\b/.test(m[1]) || /\bstatic\b/.test(m[1]) && /\breadonly\b/.test(m[1]) ? { name: m[2], kind: "const", declarators: true } : null },
    { ctx: ["type"], re: member(`(?:${TYPE2}\\s+)?${NAME}\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => NOT_MEMBER.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" } },
    { ctx: ["type"], re: member(`${TYPE2}\\s+${NAME}\\s*(?:\\{|=>)`), make: (m) => NOT_MEMBER.has(m[1]) ? null : { name: m[1], kind: "fn" } }
  ];
  csharpSpec = {
    mask: { doubleClose: true, line: ["//"], block: [["/*", "*/"]], quotes: `"'`, multi: ['$@"', '@$"', '@"', '"""'], multiClose: { '$@"': '"', '@$"': '"', '@"': '"' } },
    rules: rules6,
    skip: /^\s*(?:#|\[[^\]]*\]\s*$)/,
    cont: /^\s*(?:where|:)\b/,
    join: true,
    ifdef: true,
    enumCtx: "enum"
  };
});

// src/extract/gen/kotlin.ts
var MOD4 = "(?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|inline|value|override|operator|infix|suspend|tailrec|external|lateinit|const|expect|actual|fun(?=\\s+interface)|annotation|enum)\\s+)*", ANN2 = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*", at = (re) => new RegExp(`^\\s*${ANN2}${MOD4}${re}`), rules7, kotlinSpec;
var init_kotlin = __esm(() => {
  rules7 = [
    { ctx: ["top", "type", "enum"], re: at("companion\\s+object(?:\\s+(\\w+))?"), make: (m) => ({ open: "type", as: m[1] ? undefined : "", name: m[1] ?? undefined, kind: m[1] ? "class" : undefined }) },
    { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN2}((?:(?:public|private|protected|internal|abstract|final|open|sealed|data|inner|value|annotation|enum|fun|expect|actual|external)\\s+)*)(class|interface|object)\\s+(\\w+)`), make: (m) => ({ name: m[3], kind: "class", open: /\benum\b/.test(m[1]) ? "enum" : "type" }) },
    { ctx: ["top", "type", "enum"], re: at("fun\\s+(?:<[^>]*>\\s+)?(?:[\\w.<>?, ]+\\.)?`?(\\w+)`?\\s*\\("), make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: ["top", "type", "enum"], re: at("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
    { ctx: ["top", "type", "enum"], re: new RegExp(`^\\s*${ANN2}(?:(?:public|private|protected|internal)\\s+)*const\\s+val\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "const" }) }
  ];
  kotlinSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""'] },
    rules: rules7,
    skip: /^\s*(?:@[\w.:]+(?:\([^()]*\))?\s*|@[\w.:]+\([^)]*|(?:import|package)\b.*)$/,
    cont: /^\s*(?:where|:)\b/,
    join: true,
    enumCtx: "enum"
  };
});

// src/extract/gen/swift.ts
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
var MOD5 = "(?:(?:public|private|fileprivate|internal|open|final|indirect|static|class|mutating|nonmutating|override|convenience|required|lazy|dynamic|nonisolated|weak|unowned|distributed)\\s+)*", ATTR3 = "(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*", at2 = (re) => new RegExp(`^\\s*${ATTR3}${MOD5}${re}`), BODY2, rules8, swiftSpec;
var init_swift = __esm(() => {
  BODY2 = ["top", "type", "enum"];
  rules8 = [
    { ctx: BODY2, re: at2("extension\\s+([\\w.]+)"), make: (m) => ({ open: "type", as: m[1].split(".").pop() }) },
    { ctx: BODY2, re: at2("(class|struct|enum|protocol|actor)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
    { ctx: BODY2, re: at2("func\\s+(\\w+|[^\\w\\s(<]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: ["type", "enum"], re: at2("(init|deinit)\\b[?!]?\\s*[(<{]"), make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: BODY2, re: at2("typealias\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
    { ctx: ["enum"], re: at2("case\\s+(.+)"), make: (m) => cases(m[1].replace(/\/\/.*$/, "")) }
  ];
  swiftSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: '"', multi: ['"""'] },
    rules: rules8,
    skip: /^\s*(?:@[\w.]+(?:\([^()]*\))?\s*|@[\w.]+\([^)]*|#\w+.*)$/,
    cont: /^\s*where\b/,
    join: true
  };
});

// src/extract/gen/ruby.ts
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
var rubyMask, KEYWORD, STMT_START, DEF_NAME, CONST;
var init_ruby = __esm(() => {
  rubyMask = { line: ["#"], lineBlock: ["=begin", "=end"], quotes: "\"'`", regex: true, percent: true, heredoc: /<<[-~]?(['"`]?)([A-Za-z_]\w*)\1/ };
  KEYWORD = /(?<![\w.:@$&])(class|module|def|if|unless|while|until|case|begin|for|do|end)(?![\w?!]|\s*:(?!:))/g;
  STMT_START = /(?:^\s*|[=(\[;,|&{<+*]\s*|\b(?:then|else|do|begin|ensure|rescue|and|or|not)\s+)$/;
  DEF_NAME = /^\s*(?:(?:self|[A-Z]\w*)\.)?([A-Za-z_]\w*[?!=]?|\[\]=?|<=>|===?|=~|!=|\*\*|[+\-*/%<>!~^&|]@?|<<|>>|<=|>=)\s*(\()?/;
  CONST = /^\s*([A-Z]\w*)\s*=(?![=~>])/;
});

// src/extract/gen/scala.ts
var MOD6 = "(?:(?:private|protected|final|sealed|abstract|implicit|case|lazy|override|open|inline|transparent|opaque|infix|erased)(?:\\[[^\\]]*\\])?\\s+)*", at3 = (re) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD6}${re}`), BODY3, rules9, scalaSpec;
var init_scala = __esm(() => {
  BODY3 = ["top", "type", "enum"];
  rules9 = [
    { ctx: BODY3, re: at3("(class|trait|object|enum)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
    { ctx: BODY3, re: at3("def\\s+(\\w+|[^\\w\\s(\\[:]+)"), make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: BODY3, re: at3("type\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
    { ctx: ["enum"], re: /^\s*case\s+(\w+(?:\s*,\s*\w+)*)\s*(?:[(\[]|$|extends)/, make: (m) => ({ names: m[1].split(",").map((s) => s.trim()), kind: "const" }) }
  ];
  scalaSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""'], charLit: true },
    rules: rules9,
    skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|package\b.*|\w+\s*(?::[^=]*)?=>)\s*$/,
    cont: /^\s*(?:extends|with)\b/,
    join: true
  };
});

// src/extract/gen/dart.ts
var MOD7 = "(?:(?:static|external|factory|abstract|base|final|sealed|interface|const|late|covariant|augment)\\s+)*", TYPE3 = "[\\w.]+(?:<[^()=;]*>)?\\??", NOT_MEMBER2, BODY4, at4 = (re) => new RegExp(`^\\s*(?:@[\\w.]+(?:\\([^)]*\\))?\\s+)*${MOD7}${re}`), rules10, dartSpec;
var init_dart = __esm(() => {
  NOT_MEMBER2 = new Set(["if", "for", "while", "switch", "catch", "return", "new", "throw", "else", "assert", "super", "this", "await", "yield", "try"]);
  BODY4 = ["top", "type", "enum"];
  rules10 = [
    { ctx: BODY4, re: at4("(?:(?:abstract|base|final|sealed|interface|mixin)\\s+)*(class|mixin|enum|extension(?:\\s+type)?)\\s+(\\w+)"), make: (m) => ({ name: m[2], kind: "class", open: m[1] === "enum" ? "enum" : "type" }) },
    { ctx: BODY4, re: at4("typedef\\s+(\\w+)"), make: (m) => ({ name: m[1], kind: "type" }) },
    { ctx: ["top", "type"], re: at4("const\\s+(?:" + TYPE3 + "\\s+)?(\\w+)\\s*="), make: (m) => ({ name: m[1], kind: "const", declarators: true }) },
    { ctx: ["top", "type", "enum"], re: at4(`(?:${TYPE3}\\s+)?(?:(?:get|set)\\s+)?([A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)?)\\s*(?:<[^>()]*>)?\\s*\\(`), make: (m) => NOT_MEMBER2.has(m[1]) ? null : { name: m[1].split(".").pop(), kind: "fn" } },
    { ctx: ["top", "type", "enum"], re: at4(`(?:${TYPE3}\\s+)(?:get|set)\\s+(\\w+)`), make: (m) => ({ name: m[1], kind: "fn" }) }
  ];
  dartSpec = {
    mask: { line: ["//"], block: [["/*", "*/"]], nest: true, quotes: `"'`, multi: ['"""', "'''"] },
    rules: rules10,
    skip: /^\s*(?:@[\w.]+(?:\(.*)?|import\b.*|export\b.*|part\b.*|library\b.*)$/,
    cont: /^\s*(?:extends|implements|with|on)\b/,
    join: true,
    enumCtx: "enum"
  };
});

// src/extract/gen/lua.ts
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
var luaMask, WORD;
var init_lua = __esm(() => {
  luaMask = {
    line: ["--"],
    block: [["--[==[", "]==]"], ["--[=[", "]=]"], ["--[[", "]]"]],
    quotes: `"'`,
    multi: ["[==[", "[=[", "[["],
    multiClose: { "[==[": "]==]", "[=[": "]=]", "[[": "]]" }
  };
  WORD = /\b(function|if|for|while|do|repeat|until|end)\b/g;
});

// src/extract/gen/shell.ts
var rules11, shellSpec;
var init_shell = __esm(() => {
  rules11 = [
    { ctx: ["top"], re: /^\s*function\s+([\w.:@-]+)/, make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: ["top"], re: /^\s*([\w.:@-]+)\s*\(\s*\)/, make: (m) => ({ name: m[1], kind: "fn" }) },
    { ctx: ["top"], re: /^\s*(?:readonly|declare\s+-[a-zA-Z]*r[a-zA-Z]*|typeset\s+-[a-zA-Z]*r[a-zA-Z]*)\s+([A-Za-z_]\w*)=/, make: (m) => ({ name: m[1], kind: "const" }) }
  ];
  shellSpec = {
    mask: { line: ["#"], commentAfterSpace: true, quotes: `"'`, heredoc: /(?<!<)<<-?\s*(['"]?)(\w+)\1/ },
    rules: rules11,
    join: true
  };
});

// src/extract/gen/lines.ts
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
var indentOf2 = (s) => s.length - s.trimStart().length;
var init_lines = () => {};

// src/extract/gen/layout.ts
var zigSpec, elixirSpec, erlangSpec, haskellSpec, ocamlSpec, juliaSpec;
var init_layout = __esm(() => {
  zigSpec = {
    mask: { line: ["//"], quotes: `"'`, multi: [] },
    rules: [
      { re: /^\s*(?:pub\s+)?(?:(?:inline|export|noinline)\s+|extern(?:\s+"[^"]*")?\s+)*fn\s+(\w+)/, kind: "fn" },
      { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*(?:packed\s+|extern\s+)?(?:struct|enum|union|opaque)\b/, kind: "class" },
      { re: /^\s*(?:pub\s+)?const\s+(\w+)\s*=\s*error\b/, kind: "type" },
      { re: /^\s*(?:pub\s+)?const\s+([A-Z][A-Z0-9_]*)\s*[:=]/, kind: "const" }
    ]
  };
  elixirSpec = {
    mask: { line: ["#"], quotes: `"'`, multi: ['"""', "'''"] },
    rules: [
      { re: /^\s*defmodule\s+([\w.]+)/, kind: "class" },
      { re: /^\s*(?:defp?|defmacrop?|defguardp?|defdelegate)\s+([a-z_]\w*[?!]?)/, kind: "fn", dedupe: true },
      { re: /^\s*@(?:type|typep|opaque)\s+(\w+)/, kind: "type" }
    ]
  };
  erlangSpec = {
    mask: { line: ["%"], quotes: `"'` },
    rules: [
      { re: /^-record\(\s*(\w+)/, kind: "class" },
      { re: /^-(?:type|opaque)\s+(\w+)/, kind: "type" },
      { re: /^-define\(\s*(\w+)/, kind: "const" },
      { re: /^([a-z]\w*)\s*\(/, kind: "fn", dedupe: true }
    ]
  };
  haskellSpec = {
    mask: { line: ["--"], block: [["{-", "-}"]], nest: true, quotes: '"' },
    rules: [
      { re: /^(?:data|newtype|class)\s+(?:\(.*?\)\s*=>\s*|[A-Z]\w*\s+(?=.*=>)\S+\s*=>\s*)?([A-Z]\w*)/, kind: "class" },
      { re: /^type\s+(?:family\s+)?([A-Z]\w*)/, kind: "type" },
      { re: /^module\s+([\w.]+)/, kind: "class" },
      { re: /^([a-z_][\w']*)\s*::/, kind: "fn", dedupe: true },
      { re: /^(?!(?:data|type|newtype|class|instance|import|module|infix[lr]?|default|deriving|foreign|where|let|in|if|then|else|case|of|do)\b)([a-z_][\w']*)\b/, kind: "fn", dedupe: true }
    ]
  };
  ocamlSpec = {
    mask: { line: [], block: [["(*", "*)"]], nest: true, quotes: '"' },
    rules: [
      { re: /^\s*module\s+(?:type\s+)?([A-Z]\w*)/, kind: "class", shallow: true },
      { re: /^\s*type\s+(?:nonrec\s+)?(?:(?:'\w+|\([^)]*\))\s+)?(\w+)/, kind: "type", shallow: true },
      { re: /^\s*(?:let|and)\s+(?:rec\s+)?(?:inline\s+)?([a-z_]\w*)/, kind: "fn", dedupe: true, shallow: true },
      { re: /^\s*(?:val|external)\s+(\w+)/, kind: "fn", shallow: true },
      { re: /^\s*exception\s+(\w+)/, kind: "type", shallow: true }
    ]
  };
  juliaSpec = {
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
});

// src/extract/gen/layout2.ts
var selector = (line) => {
  const rest = line.replace(/^\s*[-+]\s*\([^)]*\)\s*/, "");
  const parts = [...rest.matchAll(/(\w+)\s*:/g)].map((p) => p[1]);
  return parts.length ? parts.map((p) => p + ":").join("") : /^\w+/.exec(rest)?.[0] ?? "";
}, C_LIKE, rSpec, perlSpec, sqlSpec, protoSpec, terraformSpec, objcSpec;
var init_layout2 = __esm(() => {
  C_LIKE = { line: ["//"], block: [["/*", "*/"]], quotes: `"'` };
  rSpec = {
    mask: { line: ["#"], quotes: `"'` },
    rules: [
      { re: /^\s*([A-Za-z_.][\w.]*)\s*(?:<-|=)\s*function\b/, kind: "fn" },
      { re: /^\s*set(?:Ref)?Class\(\s*["']([\w.]+)["']/, kind: "class" },
      { re: /^\s*setGeneric\(\s*["']([\w.]+)["']/, kind: "fn" }
    ]
  };
  perlSpec = {
    mask: { line: ["#"], lineBlock: ["=", "=cut"], quotes: `"'` },
    rules: [
      { re: /^\s*package\s+([\w:]+)/, kind: "class", scope: true },
      { re: /^\s*sub\s+(\w+)/, kind: "fn" },
      { re: /^\s*use\s+constant\s+(\w+)/, kind: "const" }
    ]
  };
  sqlSpec = {
    mask: { line: ["--"], block: [["/*", "*/"]], quotes: `'"`, multi: ["$$"] },
    rules: [
      { re: /^\s*create\s+(?:or\s+replace\s+)?(?:definer\s*=\s*\S+\s+)?(?:temp(?:orary)?\s+|unique\s+|materialized\s+)?(?:function|procedure)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "fn", until: /;\s*$|^\s*\/\s*$/ },
      { re: /^\s*create\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unlogged\s+|materialized\s+)?(?:table|view|type|schema)\s+(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "class", until: /;\s*$/ },
      { re: /^\s*create\s+(?:unique\s+)?(?:index|trigger|sequence|extension)\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?["`[]?([\w.]+)/i, kind: "type", until: /;\s*$/ }
    ]
  };
  protoSpec = {
    mask: C_LIKE,
    rules: [
      { re: /^\s*(?:message|enum|service|extend)\s+([\w.]+)/, kind: "class" },
      { re: /^\s*rpc\s+(\w+)/, kind: "fn" },
      { re: /^\s*([A-Z][A-Z0-9_]*)\s*=\s*-?\d+/, kind: "const", within: "class" }
    ]
  };
  terraformSpec = {
    mask: { line: ["#", "//"], block: [["/*", "*/"]], quotes: "'", multi: [] },
    rules: [
      { re: /^\s*(?:resource|data)\s+"([\w-]+)"\s+"([\w-]+)"/, kind: "class", name: 2, owner: 1 },
      { re: /^\s*(?:module|provider)\s+"([\w-]+)"/, kind: "class" },
      { re: /^\s*(?:variable|output)\s+"([\w-]+)"/, kind: "const" }
    ]
  };
  objcSpec = {
    mask: C_LIKE,
    rules: [
      { re: /^\s*@(?:interface|implementation|protocol)\s+(\w+)/, kind: "class", until: /^\s*@end\b/ },
      { re: /^\s*[-+]\s*\([^)]*\)\s*(\w+)/, kind: "fn", within: "class", fmt: (_m, _line, rest) => selector(rest) }
    ]
  };
});

// src/extract/gen/registry.ts
var brace = (id, exts, spec) => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanDecls(p, c, spec) }), layout = (id, exts, spec) => ({ id, exts, mask: spec.mask, symbols: (p, c) => scanLines(p, c, spec) }), NATIVE;
var init_registry = __esm(() => {
  init_scan();
  init_go();
  init_rust();
  init_java();
  init_php();
  init_c();
  init_csharp();
  init_kotlin();
  init_swift();
  init_ruby();
  init_scala();
  init_dart();
  init_lua();
  init_shell();
  init_lines();
  init_layout();
  init_layout2();
  NATIVE = [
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
});

// src/extract/gen/imports.ts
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
var indexes, MAX_SPECS2 = 400, dirOf = (p) => p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "", common = (a, b) => {
  let k = 0;
  while (k < a.length && a[k] === b[k])
    k++;
  return k;
}, norm = (p) => {
  const out = [];
  for (const s of p.split("/")) {
    if (s === "..")
      out.pop();
    else if (s && s !== ".")
      out.push(s);
  }
  return out.join("/");
}, lines = (src, re, pick = (m) => m[1]) => {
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
}, dotted = (exts) => (snap, from, spec) => {
  const parts = spec.split(".");
  for (let n = parts.length;n >= 2; n--) {
    const hit = find(snap, from, parts.slice(0, n).join("/"), exts, false);
    if (hit)
      return hit;
  }
  return null;
}, path = (exts) => (snap, from, spec) => find(snap, from, spec.replace(/^\.\//, ""), exts), ns = (sep, exts) => (snap, from, spec) => {
  const parts = spec.split(sep);
  for (let n = 0;n < parts.length; n++) {
    const hit = find(snap, from, parts.slice(n).join("/"), exts, false);
    if (hit)
      return hit;
  }
  return null;
}, JVM = (exts) => ({ extract: (s) => lines(s, /^\s*import\s+(?:static\s+)?([\w.]+)(?:\s+as\s+\w+)?\s*;?\s*$/), resolve: dotted(exts) }), INCLUDE, CSHARP, SWIFT, IMPORTS;
var init_imports = __esm(() => {
  indexes = new WeakMap;
  INCLUDE = { extract: (s) => lines(s, /^\s*#\s*(?:include|import)\s+"([^"]+)"/), resolve: path([""]) };
  CSHARP = { extract: (s) => lines(s, /^\s*(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*(?:=\s*([\w.]+))?\s*;?\s*$/, (m) => m[2] ?? m[1]), resolve: moduleResolve([".cs"], "cs:") };
  SWIFT = { extract: (s) => lines(s, /^\s*import\s+(?:(?:typealias|struct|class|enum|protocol|let|var)\s+)?([\w.]+)/), resolve: moduleResolve([".swift"], "swift:") };
  IMPORTS = {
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
});

// src/extract/lang.ts
function languageOf(path2) {
  const dot = path2.lastIndexOf(".");
  return dot < 0 ? null : byExt.get(path2.slice(dot).toLowerCase()) ?? null;
}
var javascript, python, native, LANGUAGES, byExt, CODE_EXTENSIONS, maskedLinesFor = (path2, content) => languageOf(path2)?.maskLines?.(content) ?? null, isCode = (path2) => languageOf(path2) !== null, extractSymbolsFor = (path2, content) => languageOf(path2)?.extractSymbols(path2, content) ?? [], extractImportsFor = (path2, content) => languageOf(path2)?.extractImports(content) ?? [];
var init_lang = __esm(() => {
  init_symbols();
  init_py_symbols();
  init_py_imports();
  init_registry();
  init_imports();
  init_mask();
  init_py_mask();
  javascript = {
    id: "javascript",
    exts: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
    extractSymbols,
    extractImports,
    resolveImport: resolveJsImport,
    maskLines: maskSource
  };
  python = {
    id: "python",
    exts: [".py"],
    extractSymbols: extractPySymbols,
    extractImports: extractPyImports,
    resolveImport: resolvePyImport,
    maskLines: (c) => maskPython(c).masked
  };
  native = NATIVE.map((n) => ({ id: n.id, exts: n.exts, extractSymbols: n.symbols, extractImports: IMPORTS[n.id]?.extract ?? (() => []), resolveImport: IMPORTS[n.id]?.resolve ?? (() => null), maskLines: n.mask ? (c) => maskWith(c, n.mask) : undefined }));
  LANGUAGES = [javascript, python, ...native];
  byExt = new Map;
  for (const l of LANGUAGES)
    for (const e of l.exts)
      byExt.set(e, l);
  CODE_EXTENSIONS = [...byExt.keys()];
});

// src/snapshot/walk.ts
import { readdirSync as readdirSync2, lstatSync, readFileSync as readFileSync2 } from "fs";
import { join as join4, extname } from "path";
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
      entries = readdirSync2(dir, { withFileTypes: true });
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
      const abs = join4(dir, name);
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
    return readFileSync2(abs, "utf8");
  } catch {
    return null;
  }
}
function readText(abs) {
  try {
    return readFileSync2(abs, "utf8");
  } catch {
    return "";
  }
}
var IGNORE, CODE_EXT, MAX_DEPTH = 64;
var init_walk = __esm(() => {
  init_git();
  init_lang();
  IGNORE = new Set([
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
  CODE_EXT = new Set([...CODE_EXTENSIONS, ".json", ".md", ".css", ".html", ".vue", ".svelte"]);
});

// src/extract/docs.ts
function clean(line) {
  return line.replace(COMMENT, "").replace(/(\*\/|"""|'''|-->)\s*$/, "").trim();
}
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
var MAX_CHARS = 480, MAX_HEADER_SCAN = 40, COMMENT, isComment = (line) => COMMENT.test(line) && !/^\s*#\s*(include|define|if|endif|pragma)\b/.test(line);
var init_docs = __esm(() => {
  COMMENT = /^\s*(?:\/\*+|\*\/?|\/\/+!?|#+(?!!)|--|;;+|r?"""|r?'''|<!--)\s?/;
});

// src/snapshot/hash.ts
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
var textEncoder;
var init_hash = __esm(() => {
  textEncoder = new TextEncoder;
});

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
import { readdirSync as readdirSync3 } from "fs";
import { join as join5 } from "path";
function projectModules(root, tree) {
  const out = {}, dirs = new Set([""]);
  for (const p of Object.keys(tree))
    if (p.endsWith(".cs"))
      for (let d = p.slice(0, p.lastIndexOf("/"));d; d = d.slice(0, d.lastIndexOf("/")))
        dirs.add(d);
  const cs = [];
  for (const d of [...dirs].sort()) {
    try {
      for (const e of readdirSync3(join5(root, d), { withFileTypes: true }))
        if (e.isFile() && e.name.endsWith(".csproj"))
          cs.push([d, e.name]);
    } catch {}
    if (cs.length >= MAX_PROJ)
      break;
  }
  for (const [d, name] of cs.slice(0, MAX_PROJ)) {
    const text = tryReadText(join5(root, d, name))?.slice(0, 65536) ?? "";
    for (const m of text.matchAll(/<(RootNamespace|AssemblyName)>([^<]+)<\/\1>/g)) {
      const k = "cs:" + m[2].trim().toLowerCase();
      if (k.length > 3 && !out[k])
        out[k] = d;
    }
  }
  const sw = tryReadText(join5(root, "Package.swift"))?.slice(0, 65536) ?? "";
  for (const m of sw.matchAll(/\.target\s*\(\s*name:\s*"([^"]+)"([\s\S]{0,200}?)\)/g)) {
    const p = /path:\s*"([^"]+)"/.exec(m[2])?.[1] ?? `Sources/${m[1]}`;
    out["swift:" + m[1].toLowerCase()] = p.replace(/^\.\//, "");
  }
  return { modules: out, files: [...cs.map(([d, n]) => [d, n].filter(Boolean).join("/")), ...sw ? ["Package.swift"] : []] };
}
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
var MAX_SOURCE_BYTES, looksBinary = (text) => text.slice(0, 8000).includes("\x00"), MAX_PROJ = 32, SNAPSHOT_SCHEMA = 11;
var init_build = __esm(() => {
  init_walk();
  init_lang();
  init_docs();
  init_hash();
  MAX_SOURCE_BYTES = 2 * 1024 * 1024;
});

// src/snapshot/housekeeping.ts
import { writeFileSync as writeFileSync2, existsSync as existsSync3, readFileSync as readFileSync3, appendFileSync } from "fs";
import { join as join6 } from "path";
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
  writeFileSync2(join6(getTomeDir(root), "SUMMARY.md"), lines2.join(`
`), "utf8");
}
function ensureGitignore(root) {
  const gi = join6(root, ".gitignore");
  if (!existsSync3(gi))
    return;
  if (readFileSync3(gi, "utf8").includes(".tome"))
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
var init_housekeeping = __esm(() => {
  init_paths();
});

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
var init_init = __esm(() => {
  init_build();
  init_store();
  init_housekeeping();
});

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
var init_update = __esm(() => {
  init_build();
  init_store();
  init_housekeeping();
  init_git();
});

// src/core/position.ts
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
var DEFAULT_BUDGET = 800;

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
var init_imports2 = __esm(() => {
  init_lang();
});

// src/core/query.ts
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
var STOP, wordsOf = (s) => splitWords(s).map(stem);
var init_query = __esm(() => {
  STOP = new Set(`a an the and or but if then else so than as of in on at to for from by with about into onto over under via
   is are was were be been being am do does did done doing have has had having can could should would will shall may might must
   i me my we our us you your he she it its they them their this that these those there here
   what which who whom whose where when why how not no yes any some all each every both either more most other such only own same too very just also
   please thanks thank help tell explain want need let`.split(/\s+/).filter(Boolean));
});

// src/core/compound.ts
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
var PATH_WORD = 30, STEM_WORD = 40;

// src/core/role.ts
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
var TEST_RX, AUX_RX;
var init_role = __esm(() => {
  init_query();
  TEST_RX = /(^|\/)(tests?|__tests__|spec|specs|e2e)(\/|$)|(^|\/)(test_[^/]*|[^/]*_test\.\w+|[^/]*\.(test|spec)\.\w+|[^/]*tests?\.(java|kt|cs|swift|php|rb)|conftest\.py)$/i;
  AUX_RX = /(^|\/)(experiments?|bench(marks?)?|examples?|samples?|demos?|fixtures?|scripts?|docs?|vendor|third_party|contrib)(\/|$)/i;
});

// src/core/score.ts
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
var SRC_PRIOR = 8, MIN_RELEVANCE = 6, PATH_WORD2 = 30, STEM_WORD2 = 40, PHRASE = 60, DOC_WORD = 16, DOC_COVER = 0.5, SYM_COVER = 100, SYM_FULL = 80, SYM_EXACT = 60, FILE_COVER = 40, indexCache, weightOf = (w, t) => w.get(t) ?? 1;
var init_score = __esm(() => {
  init_query();
  init_role();
  indexCache = new WeakMap;
});

// src/core/rank.ts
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
var dirOf2 = (p) => p.slice(0, p.lastIndexOf("/"));
var init_rank = __esm(() => {
  init_imports2();
  init_query();
  init_score();
});

// src/extract/skeleton.ts
function skeletonParts(path2, content) {
  const imports = extractImportsFor(path2, content).join(", ");
  const entries = extractSymbolsFor(path2, content).map((s) => ({ name: s.name, sig: s.sig }));
  return { imports, entries };
}
var init_skeleton = __esm(() => {
  init_lang();
});

// src/core/trim.ts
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
var NO_WEIGHTS;
var init_trim = __esm(() => {
  init_score();
  NO_WEIGHTS = new Map;
});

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
import { join as join7 } from "path";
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
    const { imports, entries } = skeletonParts(p, readText(join7(root, p)));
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
    const { imports, entries } = skeletonParts(p, readText(join7(root, p)));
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
var MIN_TRIM_TOKENS = 12, SEP = 1;
var init_pack = __esm(() => {
  init_skeleton();
  init_query();
  init_trim();
  init_walk();
});

// src/core/history.ts
import { existsSync as existsSync4, readFileSync as readFileSync4 } from "fs";
import { join as join8 } from "path";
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
  const p = join8(getTomeDir(root), HIST);
  if (!existsSync4(p))
    return [];
  try {
    return sanitize(JSON.parse(readFileSync4(p, "utf8")));
  } catch {
    return [];
  }
}
function pushHistory(root, entry) {
  const dir = getTomeDir(root);
  return withLock(join8(dir, "history.lock"), () => {
    const next = [...loadHistory(root), entry].slice(-MAX);
    writeAtomic(join8(dir, HIST), JSON.stringify(next));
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
var HIST = "history.json", MAX = 12;
var init_history = __esm(() => {
  init_paths();
  init_fsutil();
});

// src/core/delta.ts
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
var init_delta = __esm(() => {
  init_git();
  init_history();
});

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
var init_focus = __esm(() => {
  init_rank();
  init_pack();
  init_store();
  init_git();
  init_history();
  init_delta();
});

// src/agents/merge.ts
function findBlocks(t) {
  const spans = [];
  let dangling = false;
  let from = 0;
  for (;; ) {
    const b = t.indexOf(BEGIN, from);
    if (b < 0)
      break;
    const e = t.indexOf(END, b + BEGIN.length);
    const nextBegin = t.indexOf(BEGIN, b + BEGIN.length);
    if (e < 0 || nextBegin >= 0 && nextBegin < e) {
      dangling = true;
      from = b + BEGIN.length;
      continue;
    }
    spans.push([b, e + END.length]);
    from = e + END.length;
  }
  return { spans, dangling };
}
function mergeBlock(existing, body2, header2 = "") {
  const lines2 = body2.replace(/\r\n/g, `
`).trimEnd().split(`
`);
  const block = (eol2) => [BEGIN, ...lines2, END].join(eol2);
  if (existing === null || existing === "") {
    return { text: `${header2 ? header2 + `

` : ""}${block(`
`)}
`, action: "created" };
  }
  const bom = existing.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = bom ? existing.slice(1) : existing;
  const eol = text.includes(`\r
`) ? `\r
` : `
`;
  const { spans, dangling } = findBlocks(text);
  const warning = dangling ? "an unterminated tome block was left untouched" : undefined;
  let out;
  let action;
  if (!spans.length) {
    out = text.endsWith(`
`) ? text : text + eol;
    if (!out.endsWith(eol + eol) && !out.endsWith(`

`))
      out += eol;
    out += block(eol) + eol;
    action = "appended";
  } else {
    out = "";
    let pos = 0;
    spans.forEach(([s, e], i) => {
      out += text.slice(pos, s) + (i === 0 ? block(eol) : "");
      pos = e;
      if (i > 0 && text.startsWith(eol, pos))
        pos += eol.length;
    });
    out += text.slice(pos);
    action = bom + out === existing ? "unchanged" : "updated";
  }
  return { text: bom + out, action, warning };
}
var BEGIN = "<!-- tome:begin -->", END = "<!-- tome:end -->";

// src/adapters/mcp/definitions-lane.ts
var str, LANE_TOOLS;
var init_definitions_lane = __esm(() => {
  str = { type: "string" };
  LANE_TOOLS = [
    {
      name: "tome_task",
      description: "START HERE. Give the goal in plain words; returns the lane, budgeted context, exact next calls and A/B/C choices. No planning needed.",
      inputSchema: { type: "object", properties: { goal: str, maxTokens: { type: "number" } }, required: ["goal"] }
    },
    {
      name: "tome_edit",
      description: "Replace ONE symbol body (ref = path:symbol or A/B/C). Send only the new body, never the whole file. Pass expect = hash from tome_slice; verify=true runs typecheck and rolls back if it breaks. Replies with a one-line ack.",
      inputSchema: { type: "object", properties: { ref: str, body: str, expect: str, verify: { type: "boolean" } }, required: ["ref", "body"] }
    },
    {
      name: "tome_insert",
      description: "Add a NEW symbol (function, class, const) after the symbol at ref. Send only the new code.",
      inputSchema: { type: "object", properties: { ref: str, body: str }, required: ["ref", "body"] }
    },
    {
      name: "tome_delete",
      description: "Delete one symbol. Refused while it is still used elsewhere (pass force=true to override).",
      inputSchema: { type: "object", properties: { ref: str, force: { type: "boolean" } }, required: ["ref"] }
    },
    {
      name: "tome_replace",
      description: "Replace a string that occurs exactly once in a file. Rejected if it unbalances brackets/quotes (force=true overrides). Replies with a one-line ack.",
      inputSchema: { type: "object", properties: { path: str, old: str, new: str, force: { type: "boolean" } }, required: ["path", "old", "new"] }
    }
  ];
});

// src/adapters/mcp/definitions-ops.ts
var str2, OPS_TOOLS;
var init_definitions_ops = __esm(() => {
  str2 = { type: "string" };
  OPS_TOOLS = [
    { name: "tome_refs", description: "Every use of a name: files and line numbers, capped. Zero model work. Code only; all=true adds strings and comments.", inputSchema: { type: "object", properties: { name: str2, all: { type: "boolean" } }, required: ["name"] } },
    {
      name: "tome_rename",
      description: "Rename a symbol everywhere (whole-word). Without apply it is a dry run that reports counts; repeat with apply=true to write. Refuses name collisions.",
      inputSchema: { type: "object", properties: { from: str2, to: str2, apply: { type: "boolean" }, all: { type: "boolean" } }, required: ["from", "to"] }
    },
    {
      name: "tome_check",
      description: "Run the project's test/typecheck/check/lint/build script and return a short digest: PASS, or FAIL with the first errors and the symbols they are in.",
      inputSchema: { type: "object", properties: { script: str2, maxTokens: { type: "number" } } }
    },
    {
      name: "tome_batch",
      description: "Run many ops in one call, all-or-nothing. ops: [{op:'edit',ref,body,expect?} | {op:'insert',ref,body} | {op:'delete',ref} | {op:'replace',path,old,new} | {op:'rename',from,to}].",
      inputSchema: { type: "object", properties: { ops: { type: "array", items: { type: "object" } } }, required: ["ops"] }
    }
  ];
});

// src/adapters/mcp/definitions.ts
var NONE, TOOLS;
var init_definitions = __esm(() => {
  init_definitions_lane();
  init_definitions_ops();
  NONE = { type: "object", properties: {} };
  TOOLS = [
    { name: "tome_detect", description: "Check if Tome is ready for the current codebase", inputSchema: NONE },
    {
      name: "tome_init",
      description: "Initialize or force-rebuild the Tome snapshot",
      inputSchema: { type: "object", properties: { force: { type: "boolean" }, human: { type: "boolean" } } }
    },
    {
      name: "tome_update",
      description: "Incrementally update snapshot (only changed files)",
      inputSchema: { type: "object", properties: { human: { type: "boolean" } } }
    },
    { name: "tome_position", description: "Get the ultra-compact position string for the LLM", inputSchema: NONE },
    {
      name: "tome_focus",
      description: "Materialize minimal context under a token budget",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          maxTokens: { type: "number" },
          paths: { type: "array", items: { type: "string" } }
        }
      }
    },
    {
      name: "tome_slice",
      description: "Read one symbol body (path:symbol) or the head of a file under a token budget",
      inputSchema: {
        type: "object",
        properties: { ref: { type: "string" }, maxTokens: { type: "number" } },
        required: ["ref"]
      }
    },
    {
      name: "tome_cascade",
      description: "Multi-pass focus (survey \u2192 select \u2192 isolate) for a purpose under one token budget",
      inputSchema: {
        type: "object",
        properties: {
          purpose: { type: "string" },
          maxTokens: { type: "number" },
          def: { type: "string", description: "Path to a JSON cascade definition inside the project root" },
          definition: { type: ["object", "string"], description: "Inline cascade definition (object or JSON string)" },
          fullSkeleton: { type: "boolean", description: "Append full skeletons of the selected files" }
        }
      }
    },
    {
      name: "tome_diff",
      description: "Diff-aware context: changed symbols with bodies, files that import them, tests to run (working tree vs HEAD, or vs merge-base of base)",
      inputSchema: { type: "object", properties: { base: { type: "string" }, maxTokens: { type: "number" } } }
    },
    { name: "tome_git_delta", description: "Get current git dirty files and HEAD", inputSchema: NONE },
    ...LANE_TOOLS,
    ...OPS_TOOLS
  ];
});

// src/agents/contract.ts
var CONTRACT;
var init_contract = __esm(() => {
  CONTRACT = [
    "### Fast path",
    '1. `tome status` (not ready \u2192 `tome init`), then `tome task "<goal>"` \u2192 lane, context, exact `next:` calls. `A`/`B`/`C` are valid refs.',
    "2. `tome slice <ref>` (prints `h:hash`) \u2192 `tome edit <ref> --expect h:hash`, ONLY the new body on stdin. One line: `tome replace <path> --old X --new Y`.",
    "3. `tome check test` \u2192 short PASS/FAIL digest; never run tests and read the log yourself.",
    "More: `tome help explore|edit|check|hooks|profile`.",
    "",
    "### Output contract",
    "- Never rewrite or read a whole file; edit a symbol or string, read slices.",
    "- No restating the task, narration or recap. Work silently; reply with one line: what changed, where. Give refs, not pasted code.",
    ""
  ];
});

// src/agents/render.ts
import { existsSync as existsSync5, readFileSync as readFileSync5 } from "fs";
import { join as join9, extname as extname2 } from "path";
function readPackage(root) {
  try {
    const p = JSON.parse(readFileSync5(join9(root, "package.json"), "utf8"));
    return p && typeof p === "object" && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}
function projectInfo(root) {
  const pkg = readPackage(root);
  const byDir = new Map;
  for (const e of walk(root)) {
    const slash = e.rel.indexOf("/");
    if (e.isDir || slash < 0 || !LANG[extname2(e.rel).toLowerCase()])
      continue;
    const dir = e.rel.slice(0, slash);
    const langs = byDir.get(dir) ?? new Map;
    const lang = LANG[extname2(e.rel).toLowerCase()];
    langs.set(lang, (langs.get(lang) ?? 0) + 1);
    byDir.set(dir, langs);
  }
  const dirs = [...byDir.entries()].map(([name, langs]) => ({ name, total: [...langs.values()].reduce((a, b) => a + b, 0), lang: [...langs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 12).map(({ name, lang }) => ({ name, lang }));
  const scripts = pkg.scripts && typeof pkg.scripts === "object" ? SCRIPTS.filter((s) => str3(pkg.scripts[s])).map((s) => [s, str3(pkg.scripts[s]).slice(0, 70)]) : [];
  const bin = typeof pkg.bin === "string" ? [pkg.bin] : pkg.bin && typeof pkg.bin === "object" ? Object.values(pkg.bin).map(str3) : [];
  const entry = [...bin, str3(pkg.main)].filter(Boolean).slice(0, 4);
  const first = (scripts[0]?.[1] ?? "").split(" ")[0];
  const runner = RUNNERS.find(([f]) => existsSync5(join9(root, f)))?.[1] ?? (["bun", "pnpm", "yarn"].includes(first) ? first : "npm");
  return { name: str3(pkg.name) || root.split("/").filter(Boolean).pop() || "project", description: str3(pkg.description), dirs, scripts, runner, entry };
}
function renderAgents(i) {
  const map = i.dirs.map((d) => `- \`${d.name}/\` \u2014 ${d.lang}`);
  const run2 = i.scripts.map(([s, cmd]) => `- \`${i.runner} run ${s}\` \u2192 \`${cmd}\``);
  return [
    "## Working in this repo with Tome",
    "Token-budgeted code index for LLMs. Use it instead of reading files. (No global install? `bunx tome-llm` or `npx tome-llm`.)",
    "",
    ...CONTRACT,
    ...map.length ? ["### Project map", ...map, ""] : [],
    ...i.entry.length ? [`Entry points: ${i.entry.map((e) => `\`${e}\``).join(", ")}`, ""] : [],
    ...run2.length ? ["### Run", ...run2, ""] : [],
    `MCP (if connected via \`tome mcp\`): ${TOOLS.map((t) => `\`${t.name}\``).join(" ")}`
  ].join(`
`).trimEnd();
}
function renderLlms(i) {
  return [
    "## Start here",
    "- [AGENTS.md](AGENTS.md): how to work in this repo with Tome \u2014 read first",
    '- First commands: `tome status` \u2192 `tome init` (if needed) \u2192 `tome task "<goal>"`',
    ...i.dirs.length ? ["", "## Code map", ...i.dirs.map((d) => `- [${d.name}/](${d.name}/): ${d.lang}`)] : []
  ].join(`
`);
}
var LANG, SCRIPTS, RUNNERS, str3 = (x) => typeof x === "string" ? x : "", agentsHeader = (i) => `# ${i.name} \u2014 agent guide`, llmsHeader = (i) => `# ${i.name}

> ${i.description || "Codebase indexed with Tome for token-efficient LLM context."}`;
var init_render = __esm(() => {
  init_walk();
  init_definitions();
  init_contract();
  LANG = {
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".mjs": "JavaScript",
    ".cjs": "JavaScript",
    ".py": "Python",
    ".vue": "Vue",
    ".svelte": "Svelte",
    ".md": "Markdown",
    ".json": "JSON",
    ".css": "CSS",
    ".html": "HTML"
  };
  SCRIPTS = ["test", "build", "lint", "typecheck", "check", "dev", "start"];
  RUNNERS = [["bun.lockb", "bun"], ["bun.lock", "bun"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"]];
});

// src/agents/write.ts
var exports_write = {};
__export(exports_write, {
  writeGuides: () => writeGuides
});
import { lstatSync as lstatSync2, readFileSync as readFileSync6, realpathSync, statSync as statSync3, chmodSync } from "fs";
import { join as join10, relative, isAbsolute } from "path";
function writeGuides(root, opts = {}) {
  const info = projectInfo(root);
  const targets = [
    ...opts.agents === false ? [] : [["AGENTS.md", renderAgents(info), agentsHeader(info)]],
    ...opts.llms === false ? [] : [["llms.txt", renderLlms(info), llmsHeader(info)]]
  ];
  const results = [];
  for (const [file, body2, header2] of targets) {
    const path2 = join10(root, file);
    let target = path2;
    let existing = null;
    let mode = null;
    try {
      const st = lstatSync2(path2);
      if (st.isSymbolicLink()) {
        target = realpathSync(path2);
        const rel = relative(realpathSync(root), target);
        if (rel.startsWith("..") || isAbsolute(rel)) {
          results.push({ file, action: "skipped", warning: "symlink points outside the project; not touched" });
          continue;
        }
      }
      const real = statSync3(target);
      if (!real.isFile()) {
        results.push({ file, action: "skipped", warning: "not a regular file; not touched" });
        continue;
      }
      mode = real.mode;
      existing = readFileSync6(target, "utf8");
    } catch (e) {
      if (e?.code !== "ENOENT") {
        results.push({ file, action: "skipped", warning: `cannot read (${e?.code ?? "error"}); not touched` });
        continue;
      }
      target = path2;
    }
    const merged = mergeBlock(existing, body2, header2);
    if (!opts.check && !opts.print && merged.action !== "unchanged") {
      writeAtomic(target, merged.text);
      if (mode !== null)
        chmodSync(target, mode & 511);
    }
    results.push({ file, action: merged.action, warning: merged.warning, text: opts.print ? merged.text : undefined });
  }
  return results;
}
var init_write = __esm(() => {
  init_render();
  init_fsutil();
});

// src/snapshot/watch.ts
var exports_watch = {};
__export(exports_watch, {
  watch: () => watch
});
import { watch as fsWatch } from "fs";
function watch(opts = {}) {
  const root = opts.root ?? process.cwd();
  const debounceMs = opts.debounceMs ?? 400;
  let timer = null;
  let closed = false;
  let running = false;
  let again = false;
  const run2 = async () => {
    if (closed)
      return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      const { snap, changed } = await update({ root, human: opts.human });
      opts.onUpdate?.({ changed, hash: snap.hash });
      if (changed.length) {
        console.error(`[tome watch] ${changed.length} change(s) \u2192 ${snap.hash.slice(0, 8)}`);
      }
    } catch (e) {
      console.error("[tome watch] update failed:", e?.message || e);
    } finally {
      running = false;
      if (again) {
        again = false;
        trigger();
      }
    }
  };
  const trigger = () => {
    if (closed)
      return;
    if (timer)
      clearTimeout(timer);
    timer = setTimeout(run2, debounceMs);
  };
  const watchers = [];
  try {
    watchers.push(fsWatch(root, { recursive: true }, (_ev, filename) => {
      if (!filename)
        return;
      const f = filename.replace(/\\/g, "/");
      if (IGNORED_PREFIXES.some((p) => f.startsWith(p)))
        return;
      trigger();
    }));
  } catch {
    try {
      watchers.push(fsWatch(root, () => trigger()));
    } catch (e) {
      console.error("[tome watch] cannot watch:", e);
    }
  }
  console.error(`[tome watch] watching ${root} (debounce ${debounceMs}ms)`);
  return {
    close: () => {
      closed = true;
      if (timer)
        clearTimeout(timer);
      for (const w of watchers) {
        try {
          w.close();
        } catch {}
      }
    }
  };
}
var IGNORED_PREFIXES;
var init_watch = __esm(() => {
  init_update();
  IGNORED_PREFIXES = [".tome", "node_modules", ".git"];
});

// src/stats/log.ts
import { appendFileSync as appendFileSync2, readFileSync as readFileSync7, statSync as statSync4 } from "fs";
import { join as join11 } from "path";
function logCall(root, tool, args, result) {
  try {
    const out = typeof result === "string" ? result : JSON.stringify(result);
    const rec = { ts: Date.now(), tool, lane: result?.lane, inTok: estimateTokens(JSON.stringify(args ?? {})), outTok: estimateTokens(out ?? "") };
    const f = statsFile(root);
    try {
      if (statSync4(f).size > MAX_BYTES)
        writeAtomic(f, readFileSync7(f, "utf8").split(`
`).slice(-2000).join(`
`));
    } catch {}
    appendFileSync2(f, JSON.stringify(rec) + `
`);
  } catch {}
}
function readCalls(root) {
  try {
    return readFileSync7(statsFile(root), "utf8").split(`
`).filter(Boolean).flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}
var MAX_BYTES = 1e6, statsFile = (root) => join11(getTomeDir(root), "stats.jsonl");
var init_log = __esm(() => {
  init_paths();
  init_fsutil();
});

// src/edit/ack.ts
import { createHash } from "crypto";
function ack(kind, path2, name, from, to, added, removed, hash) {
  const at5 = name ? `${path2}:${name}` : path2;
  const delta2 = `+${added}/-${removed}`;
  return { ok: true, path: path2, name, hash, text: `ok ${kind} ${at5} L${from[0]}-${from[1]}\u2192L${to[0]}-${to[1]} ${delta2} h:${hash}` };
}
var hashText = (s) => createHash("sha1").update(s).digest("hex").slice(0, 8), fail = (text, path2) => ({ ok: false, text, path: path2 });
var init_ack = () => {};

// src/core/slice.ts
import { readFileSync as readFileSync8, statSync as statSync5, existsSync as existsSync6, realpathSync as realpathSync2 } from "fs";
import { resolve, relative as relative2, isAbsolute as isAbsolute2 } from "path";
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
function isFile(p) {
  try {
    return statSync5(p).isFile();
  } catch {
    return false;
  }
}
function fail2(text, path2) {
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
  if (!existsSync6(getSnapshotPath(root)))
    return fail2("not-ready");
  if (ref.includes("\x00"))
    return fail2("invalid-path");
  let path2 = ref;
  let name;
  const i = ref.lastIndexOf(":");
  if (i > 0 && !isFile(resolve(root, ref))) {
    path2 = ref.slice(0, i);
    name = ref.slice(i + 1);
  }
  const abs = resolve(root, path2);
  const rel = relative2(resolve(root), abs);
  if (rel.startsWith("..") || isAbsolute2(rel))
    return fail2("outside-root", path2);
  try {
    const real = relative2(realpathSync2(root), realpathSync2(abs));
    if (real.startsWith("..") || isAbsolute2(real))
      return fail2("outside-root", path2);
  } catch {
    return fail2("missing-file", path2);
  }
  let content;
  try {
    if (!statSync5(abs).isFile())
      return fail2("not-a-file", path2);
    content = readFileSync8(abs, "utf8");
  } catch {
    return fail2("missing-file", path2);
  }
  const lines2 = content.split(`
`);
  const syms = extractSymbolsFor(path2, content);
  const target = name ? symbolCandidates(syms, name)[0] : syms[0];
  if (name && !target)
    return fail2(`symbol-not-found: ${name}`, path2);
  if (!target) {
    const r2 = clip(`### ${path2}`, lines2.slice(0, FALLBACK_LINES), maxTokens);
    return { ok: true, ...r2, path: path2 };
  }
  const body2 = lines2.slice(target.start - 1, target.end);
  const r = clip(`### ${path2}:${target.name}`, body2, maxTokens);
  return { ok: true, ...r, path: path2, name: target.name, hash: hashText(body2.join(`
`)) };
}
var FALLBACK_LINES = 80;
var init_slice = __esm(() => {
  init_paths();
  init_lang();
  init_ack();
});

// src/campaign/plan.ts
function defaultCascade(purpose, rawBudget = 900) {
  const budget = normalizeBudget(rawBudget, 900);
  const b1 = Math.floor(budget * 0.25);
  const b2 = Math.floor(budget * 0.35);
  const b3 = budget - b1 - b2;
  return {
    id: "cascade",
    purpose,
    totalBudget: budget,
    phases: [
      { id: "survey", goal: "orient on structure and entry points", budget: b1, query: purpose },
      { id: "select", goal: "select related modules and edges", budget: b2, query: purpose },
      { id: "isolate", goal: "isolate exact symbols for the task", budget: b3, query: purpose, bodies: true }
    ]
  };
}
var init_plan = () => {};

// src/campaign/def.ts
import { readFileSync as readFileSync9, realpathSync as realpathSync3 } from "fs";
import { resolve as resolve2, relative as relative3, isAbsolute as isAbsolute3 } from "path";
function parseCascadeDef(input, fallbackBudget = 900) {
  let raw = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch (e) {
      throw new Error(`invalid cascade JSON: ${e.message}`);
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("cascade definition must be an object");
  const list = raw.phases;
  if (!Array.isArray(list) || !list.length)
    throw new Error("cascade definition needs a non-empty phases array");
  if (list.length > MAX_PHASES)
    throw new Error(`cascade definition allows at most ${MAX_PHASES} phases`);
  const totalBudget = normalizeBudget(raw.totalBudget ?? raw.budget, fallbackBudget);
  const phases = list.map((p, i) => {
    if (!p || typeof p !== "object" || Array.isArray(p))
      throw new Error(`phase ${i} must be an object`);
    const id = str4(p.id) || `phase${i + 1}`;
    const out = { id, goal: str4(p.goal) || str4(p.description) || id, budget: normalizeBudget(p.budget, Math.floor(totalBudget / list.length)) };
    const query = str4(p.query);
    if (query)
      out.query = query;
    const paths = strs(p.paths);
    if (paths)
      out.paths = paths;
    const expose = strs(p.expose);
    if (expose)
      out.expose = expose;
    const silent = bool(p.silent);
    if (silent !== undefined)
      out.silent = silent;
    const bodies = bool(p.bodies);
    if (bodies !== undefined)
      out.bodies = bodies;
    return out;
  });
  return {
    id: str4(raw.id) || "custom",
    purpose: str4(raw.purpose) || str4(raw.goal) || "custom cascade",
    phases,
    totalBudget,
    fullSkeleton: bool(raw.fullSkeleton) ?? false
  };
}
function loadCascadeDef(root, path2, fallbackBudget = 900) {
  const abs = isAbsolute3(path2) ? resolve2(path2) : resolve2(root, path2);
  const rel = relative3(resolve2(root), abs);
  if (rel.startsWith("..") || isAbsolute3(rel))
    throw new Error("cascade definition outside project root");
  let real;
  try {
    real = relative3(realpathSync3(root), realpathSync3(abs));
  } catch {
    throw new Error(`cascade definition not found: ${path2}`);
  }
  if (real.startsWith("..") || isAbsolute3(real))
    throw new Error("cascade definition outside project root");
  let text;
  try {
    text = readFileSync9(abs, "utf8");
  } catch {
    throw new Error(`cascade definition not readable: ${path2}`);
  }
  return parseCascadeDef(text, fallbackBudget);
}
var MAX_PHASES = 16, str4 = (x) => typeof x === "string" && x.trim() ? x.trim() : undefined, bool = (x) => typeof x === "boolean" ? x : undefined, strs = (x) => Array.isArray(x) ? x.filter((v) => typeof v === "string" && !!v) : undefined;
var init_def = () => {};

// src/core/pin.ts
function pinBodies(root, query, files, budget) {
  const snap = loadSnapshot(root);
  if (!snap)
    return null;
  const tokens = queryTokens(query);
  const out = { context: "", used: 0, paths: [], hash: snap.hash };
  if (!tokens.length || budget < MIN_ROOM)
    return out;
  const w = idfWeights(buildIndex(snap), tokens);
  const order = files.slice(0, MAX_FILES);
  const candidates = Object.values(snap.symbols).filter((s) => order.includes(s.path) && s.kind !== "class").map((s) => ({ s, score: symbolScore(s.name, tokens, w), rank: order.indexOf(s.path) })).filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.rank - b.rank);
  const blocks = [];
  for (const [n, { s }] of candidates.entries()) {
    const room = budget - out.used;
    if (room < MIN_ROOM)
      break;
    const cap = n === 0 ? TOP_SYMBOL_CAP : PER_SYMBOL_CAP;
    const r = sliceSymbol(root, `${s.path}:${s.name}`, Math.min(cap, room));
    if (!r.ok)
      continue;
    blocks.push(r.text);
    out.used += r.used + 1;
    if (!out.paths.includes(s.path))
      out.paths.push(s.path);
  }
  out.context = blocks.join(`

`);
  return out;
}
var PER_SYMBOL_CAP = 160, TOP_SYMBOL_CAP = 320, MIN_ROOM = 20, MAX_FILES = 16;
var init_pin = __esm(() => {
  init_store();
  init_query();
  init_score();
  init_slice();
});

// src/campaign/helpers.ts
function filterExpose(focus, expose) {
  if (!expose?.length)
    return focus;
  return focus.filter((p) => expose.some((e) => p === e || p.startsWith(e) || e.startsWith(p)));
}
function pinnedMat(query, budget, hash, ctx, used, paths) {
  const receipt = { ...emptyReceipt(budget, query), used, kept: paths };
  const position = { snapshotHash: hash, focus: paths, delta: [], budget: budget - used, ts: Date.now() };
  return { position, context: ctx, usedTokens: used, receipt };
}
var MAX_CARRY = 16;
var init_helpers = () => {};

// src/campaign/run.ts
function runCampaign(root, campaign) {
  const results = [];
  const receipts = [];
  const shown = new Set;
  let carry = [];
  let used = 0;
  let slack = 0;
  const totalBudget = campaign.totalBudget ?? 1200;
  const header2 = clipToTokens(`campaign:${campaign.id} phases:${campaign.phases.length}`, totalBudget);
  const contextParts = [header2];
  used += estimateTokens(header2) + 1;
  let sawHeader = false;
  for (const phase of campaign.phases) {
    if (used >= totalBudget)
      break;
    const label = `## ${phase.id}: ${phase.goal}
`;
    const allowed = Math.min(phase.budget + slack, totalBudget - used) - estimateTokens(label);
    if (allowed <= 0)
      continue;
    const query = phase.query || phase.goal;
    let mat;
    let text;
    if (phase.bodies) {
      const pin = pinBodies(root, query, carry, allowed);
      if (!pin)
        continue;
      mat = pinnedMat(query, allowed, pin.hash, pin.context, pin.used, pin.paths);
      text = pin.context;
    } else {
      const req = {
        query,
        paths: [...phase.paths || [], ...carry],
        exclude: [...shown],
        maxTokens: allowed,
        record: false
      };
      const m = materialize(root, req);
      if (!m)
        continue;
      mat = m;
      text = m.context.split(`

`).slice(sawHeader ? 1 : 0).join(`

`);
      sawHeader = true;
    }
    for (const p of mat.receipt.kept)
      shown.add(p);
    const exposed = filterExpose(mat.position.focus, phase.expose);
    carry = [...new Set([...carry, ...exposed])].slice(0, MAX_CARRY);
    results.push({ id: phase.id, goal: phase.goal, mat, exposed, silent: !!phase.silent });
    receipts.push(mat.receipt);
    let spent = 0;
    if (!phase.silent && text.trim()) {
      const block = label + text;
      const cost = estimateTokens(block) + 1;
      if (used + cost <= totalBudget) {
        contextParts.push(block);
        used += cost;
        spent = cost;
      }
    }
    slack = Math.max(0, allowed + estimateTokens(label) - spent);
  }
  if (campaign.fullSkeleton && shown.size) {
    const snap = loadSnapshot(root);
    const extra = snap ? fullSkeletonExport(root, snap, [...shown], totalBudget - used - 1) : "";
    if (extra) {
      contextParts.push(extra);
      used += estimateTokens(extra) + 1;
    }
  }
  let context = contextParts.filter(Boolean).join(`

`);
  while (contextParts.length > 1 && estimateTokens(context) > totalBudget) {
    contextParts.pop();
    context = contextParts.filter(Boolean).join(`

`);
  }
  used = estimateTokens(context);
  const last = results[results.length - 1];
  const position = last ? { ...last.mat.position, focus: carry.slice(0, 12), budget: Math.max(0, totalBudget - used) } : { snapshotHash: "none", focus: [], delta: [], budget: totalBudget, ts: Date.now() };
  if (last)
    recordFromPosition(root, position, campaign.purpose, used);
  return {
    id: campaign.id,
    purpose: campaign.purpose,
    phases: results,
    context,
    usedTokens: used,
    position,
    receipts
  };
}
var init_run = __esm(() => {
  init_focus();
  init_pin();
  init_history();
  init_pack();
  init_store();
  init_helpers();
});

// src/adapters/git-diff.ts
import { execFileSync as execFileSync2 } from "child_process";
function git(root, args) {
  try {
    return execFileSync2("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 512 * 1024 * 1024 });
  } catch {
    return null;
  }
}
function parseUnifiedZero(out) {
  const files = [];
  let cur = null;
  for (const line of out.split(`
`)) {
    if (line.startsWith("diff --git ")) {
      cur = { path: "", status: "M", hunks: [], added: 0, removed: 0 };
      files.push(cur);
      continue;
    }
    if (!cur)
      continue;
    let m;
    if (line.startsWith("rename from ")) {
      cur.oldPath = unquote(line.slice(12));
      cur.status = "R";
    } else if (line.startsWith("rename to "))
      cur.path = unquote(line.slice(10));
    else if (line.startsWith("new file mode"))
      cur.status = "A";
    else if (line.startsWith("deleted file mode"))
      cur.status = "D";
    else if (m = /^Binary files (.+) and (.+) differ$/.exec(line)) {
      cur.binary = true;
      cur.path ||= unquote(m[2] === "/dev/null" ? m[1] : m[2]);
    } else if (line.startsWith("--- ")) {
      if (line !== "--- /dev/null")
        cur.path ||= unquote(line.slice(4).replace(/\t$/, ""));
    } else if (line.startsWith("+++ ")) {
      if (line !== "+++ /dev/null")
        cur.path = unquote(line.slice(4).replace(/\t$/, ""));
    } else if (m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)) {
      const start = Number(m[2]);
      const count = m[3] === undefined ? 1 : Number(m[3]);
      cur.removed += m[1] === undefined ? 1 : Number(m[1]);
      cur.added += count;
      cur.hunks.push(count === 0 ? [Math.max(1, start), start + 1] : [start, start + count - 1]);
    }
  }
  return files.filter((f) => f.path);
}
function gitDiff(root, ref) {
  if (git(root, ["rev-parse", "--is-inside-work-tree"]) === null)
    return { available: false, base: "", rev: "", files: [], message: "not a git work tree" };
  let base = git(root, ["rev-parse", "--verify", "-q", "HEAD"]) !== null ? "HEAD" : EMPTY_TREE;
  if (ref) {
    if (git(root, ["rev-parse", "--verify", "-q", ref]) === null)
      return { available: false, base: ref, rev: "", files: [], message: `unknown ref: ${ref}` };
    base = git(root, ["merge-base", ref, "HEAD"])?.trim() || ref;
  }
  const out = git(root, ["-c", "core.quotepath=off", "diff", "--unified=0", "--no-color", "--no-ext-diff", "--no-prefix", "-M", base]) ?? "";
  const files = parseUnifiedZero(out).filter((f) => !ownIndex(f.path));
  const seen = new Set(files.map((f) => f.path));
  for (const p of (git(root, ["ls-files", "-o", "--exclude-standard", "-z"]) ?? "").split("\x00").filter(Boolean)) {
    if (!seen.has(p) && !ownIndex(p))
      files.push({ path: p, status: "A", hunks: [[1, Number.MAX_SAFE_INTEGER]], added: 0, removed: 0, untracked: true });
  }
  return { available: true, base: ref ?? (base === "HEAD" ? "HEAD" : "empty"), rev: base, files };
}
function gitShow(root, rev, path2) {
  return git(root, ["show", `${rev}:${path2}`]);
}
var EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904", unquote = (p) => p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1).replace(/\\(["\\tn])/g, (_, c) => ({ '"': '"', "\\": "\\", t: "\t", n: `
` })[c]) : p, ownIndex = (p) => p === ".tome" || p.startsWith(".tome/");
var init_git_diff = () => {};

// src/core/diff-symbols.ts
function touchedSymbols(syms, hunks, fileLines) {
  const clipped = hunks.map(([a, b]) => [a, Math.min(b, fileLines)]);
  const total = clipped.reduce((n, [a, b]) => n + Math.max(0, b - a + 1), 0);
  const cand = syms.map((s) => ({ s, n: overlap(s, clipped) })).filter((c) => c.n > 0);
  const maximalInside = (outer) => {
    const kids = cand.filter((c) => inside(c.s, outer));
    return kids.filter((k) => !kids.some((o) => o !== k && inside(k.s, o.s)));
  };
  const touched = [];
  for (const c of cand) {
    const own = c.n - maximalInside(c.s).reduce((n, k) => n + k.n, 0);
    if (own > 0)
      touched.push({ ...c.s, changed: own });
  }
  const outermost = cand.filter((c) => !cand.some((o) => inside(c.s, o.s)));
  const topLevel = Math.max(0, total - outermost.reduce((n, c) => n + c.n, 0));
  return { touched: touched.sort((a, b) => a.start - b.start), topLevel };
}
var overlap = (s, hunks) => hunks.reduce((n, [a, b]) => n + Math.max(0, Math.min(s.end, b) - Math.max(s.start, a) + 1), 0), inside = (inner, outer) => inner !== outer && inner.start >= outer.start && inner.end <= outer.end;

// src/core/diff-analyze.ts
import { join as join12 } from "path";
function analyze(root, gd) {
  const out = [];
  for (const f of gd.files) {
    const c = { path: f.path, oldPath: f.oldPath, status: f.status, added: f.added, removed: f.removed, touched: [], topLevel: 0, removedNames: [] };
    if (isCode(f.path) && !f.binary) {
      if (f.status === "D") {
        const old = gitShow(root, gd.rev, f.path);
        c.removedNames = old ? extractSymbolsFor(f.path, old).map((s) => s.name).slice(0, 12) : [];
      } else {
        const text = tryReadText(join12(root, f.path));
        if (text !== null) {
          const syms = extractSymbolsFor(f.path, text);
          if (f.untracked) {
            c.added = text.split(`
`).length;
            c.touched = syms.map((s) => ({ ...s, changed: s.end - s.start + 1 }));
          } else
            Object.assign(c, touchedSymbols(syms, f.hunks, text.split(`
`).length));
        }
      }
    }
    out.push(c);
  }
  return out.sort((a, b) => b.added + b.removed - (a.added + a.removed) || a.path.localeCompare(b.path));
}
var init_diff_analyze = __esm(() => {
  init_git_diff();
  init_lang();
  init_walk();
});

// src/core/impact.ts
import { join as join13 } from "path";
function importersMap(snap) {
  const hit = reverseCache.get(snap);
  if (hit)
    return hit;
  const m = new Map;
  for (const [from, specs] of Object.entries(snap.imports)) {
    const targets = new Set;
    for (const spec of specs) {
      const to = resolveImport(snap, from, spec);
      if (to && to !== from)
        targets.add(to);
    }
    for (const to of targets)
      m.set(to, [...m.get(to) ?? [], from]);
  }
  for (const list of m.values())
    list.sort();
  reverseCache.set(snap, m);
  return m;
}
function impactOf(root, snap, changed, skip, max = 12) {
  const rev = importersMap(snap);
  const text = new Map;
  const out = new Map;
  for (const c of changed) {
    for (const target of [c.path, c.oldPath].filter((x) => !!x)) {
      for (const imp of rev.get(target) ?? []) {
        if (skip.has(imp))
          continue;
        const entry = out.get(imp) ?? { path: imp, uses: [], of: target };
        out.set(imp, entry);
        if (!c.names.length)
          continue;
        if (!text.has(imp) && text.size < MAX_READS)
          text.set(imp, tryReadText(join13(root, imp)) ?? "");
        const body2 = text.get(imp) ?? "";
        for (const n of c.names)
          if (!entry.uses.includes(n) && new RegExp(`(?<![\\w$])${esc(n)}(?![\\w$])`).test(body2))
            entry.uses.push(n);
      }
    }
  }
  return [...out.values()].sort((a, b) => b.uses.length - a.uses.length || a.path.localeCompare(b.path)).slice(0, max);
}
function testsFor(snap, changed, skip, limit = 8) {
  const rev = importersMap(snap);
  const direct = new Set;
  for (const c of changed)
    for (const i of rev.get(c) ?? [])
      if (TEST_RE.test(i) && !skip.has(i))
        direct.add(i);
  const stems = changed.map(stemOf).filter((s) => s.length >= 3);
  const named = Object.keys(snap.tree).filter((p) => snap.tree[p].kind === "file" && TEST_RE.test(p) && !direct.has(p) && !skip.has(p)).filter((p) => stems.some((s) => (p.split("/").pop() ?? "").toLowerCase().includes(s))).sort();
  return [...[...direct].sort(), ...named].slice(0, limit);
}
var MAX_READS = 40, TEST_RE, reverseCache, esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), stemOf = (p) => (p.split("/").pop() ?? "").replace(/\.[^.]+$/, "").replace(/^test_/, "").replace(/[._-](test|spec)$/, "").toLowerCase();
var init_impact = __esm(() => {
  init_imports2();
  init_walk();
  TEST_RE = /(^|\/)(tests?|__tests__|specs?)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]*$|_test\.[a-z]+$/i;
  reverseCache = new WeakMap;
});

// src/core/diff.ts
function take(items, limit, label) {
  const out = [];
  let spent = 0;
  for (const it of items) {
    const cost = estimateTokens(it) + 1;
    if (spent + cost > limit - 4)
      break;
    out.push(it);
    spent += cost;
  }
  return out.length < items.length && limit >= 6 ? [...out, `\u2026+${items.length - out.length} ${label}`] : out;
}
function materializeDiff(root, req = {}) {
  const gd = gitDiff(root, req.base);
  if (!gd.available)
    return { error: gd.message ?? "git unavailable" };
  const budget = normalizeBudget(req.maxTokens, DIFF_BUDGET);
  const files = analyze(root, gd);
  const snap = loadSnapshot(root);
  const skip = new Set(files.flatMap((f) => [f.path, ...f.oldPath ? [f.oldPath] : []]));
  const shortNames = (f) => [...new Set([...f.touched, ...f.removedNames.map((n) => ({ name: n }))].flatMap((t) => [t.name.split(".").pop(), ...t.name.includes(".") ? [t.name.split(".")[0]] : []]))].filter((n) => n.length >= 3);
  const impact = snap ? impactOf(root, snap, files.map((f) => ({ path: f.path, oldPath: f.oldPath, names: shortNames(f) })), skip) : [];
  const tests = snap ? testsFor(snap, files.flatMap((f) => [f.path, ...f.oldPath ? [f.oldPath] : []]), skip) : [];
  const nSyms = files.reduce((n, f) => n + f.touched.length, 0);
  const header2 = clipToTokens(`tome:${snap ? snap.hash.slice(0, 8) : "no-index"} diff:${gd.base} files:${files.length} symbols:${nSyms}`, budget);
  const rest = Math.max(0, budget - estimateTokens(header2) - 1);
  let slack = 0;
  const section = (title, share, build) => {
    const limit = Math.floor(rest * share) + slack - estimateTokens(title) - 1;
    const items = limit > 4 ? build(limit) : [];
    slack = Math.max(0, limit - items.reduce((n, i) => n + estimateTokens(i) + 1, 0));
    return items.length ? [title, ...items] : [];
  };
  const changed = section("## changed", SHARE.changed, (l) => take(files.length ? files.map(fileBlock) : [`(no changes vs ${gd.base})`], l, "files"));
  const bodies = section("## bodies", SHARE.bodies, (l) => {
    const syms = files.flatMap((f) => f.touched.map((t) => ({ path: f.path, name: t.name, n: t.changed }))).sort((a, b) => b.n - a.n).slice(0, 40);
    const blocks = [];
    let spent = 0;
    for (const [i, s] of syms.entries()) {
      const room = l - spent - 6;
      if (room < 20)
        break;
      const r = sliceSymbol(root, `${s.path}:${s.name}`, Math.min(i === 0 ? 320 : 160, room));
      if (!r.ok)
        continue;
      blocks.push(r.text);
      spent += estimateTokens(r.text) + 1;
    }
    return blocks;
  });
  const impactLines = impact.map((i) => `${i.path} \u2014 ${i.uses.length ? "uses " + i.uses.join(", ") : "imports " + i.of}`);
  const impactSec = section("## impact", SHARE.impact, (l) => take(snap ? impactLines : ["(no index: run `tome init` for importers and tests)"], l, "files"));
  const testSec = section("## tests", SHARE.tests, (l) => take(tests, l, "tests"));
  const secs = [changed, bodies, impactSec, testSec];
  const render2 = () => [header2, ...secs.filter((s) => s.length).map((s) => s.join(`
`))].filter(Boolean).join(`

`);
  let context = render2();
  for (let i = secs.length - 1;i >= 0 && estimateTokens(context) > budget; i--) {
    while (secs[i].length > 1 && estimateTokens(context) > budget) {
      secs[i].pop();
      context = render2();
    }
    if (estimateTokens(context) > budget && secs[i].length) {
      secs[i] = [];
      context = render2();
    }
  }
  context = clipToTokens(context, budget);
  return { context, usedTokens: estimateTokens(context), base: gd.base, files, impact, tests };
}
var DIFF_BUDGET = 1200, SHARE, fileBlock = (f) => [
  `${f.path}${f.oldPath ? ` \u2190 ${f.oldPath}` : ""} ${f.status} +${f.added} \u2212${f.removed}`,
  ...f.touched.map((t) => `  ${t.sig}  L${t.start}-${t.end} \xD7${t.changed}`),
  ...f.topLevel ? [`  (top level) \xD7${f.topLevel}`] : [],
  ...f.removedNames.length ? [`  removed: ${f.removedNames.join(", ")}`] : []
].join(`
`);
var init_diff = __esm(() => {
  init_git_diff();
  init_diff_analyze();
  init_store();
  init_slice();
  init_impact();
  SHARE = { changed: 0.4, bodies: 0.35, impact: 0.15, tests: 0.1 };
});

// src/lane/choices.ts
import { readFileSync as readFileSync10 } from "fs";
import { join as join14 } from "path";
function load(root) {
  try {
    const s = JSON.parse(readFileSync10(file(root), "utf8"));
    return s && typeof s === "object" && !Array.isArray(s) ? s : {};
  } catch {
    return {};
  }
}
function saveChoices(root, refs) {
  const map = {};
  refs.slice(0, LETTERS.length).forEach((r, i) => map[LETTERS[i]] = r);
  const now = Date.now();
  const store = Object.fromEntries(Object.entries(load(root)).filter(([, v]) => now - v.ts < TTL_MS));
  store[session()] = { ts: now, map };
  try {
    writeAtomic(file(root), JSON.stringify(store));
  } catch {}
  return map;
}
function resolveRef(root, ref) {
  if (!/^[A-C]$/i.test(ref))
    return ref;
  return load(root)[session()]?.map?.[ref.toUpperCase()] ?? ref;
}
var LETTERS, TTL_MS, file = (root) => join14(getTomeDir(root), "lane.json"), session = () => process.env.TOME_SESSION ?? `ppid${process.ppid}`;
var init_choices = __esm(() => {
  init_paths();
  init_fsutil();
  LETTERS = ["A", "B", "C"];
  TTL_MS = 6 * 3600000;
});

// src/lane/vocab.ts
var any = (words) => `(?:${words.join("|")})`, polite = "(?:please\\s+|can you\\s+|could you\\s+|let's\\s+|we should\\s+|i (?:want|need) to\\s+)?", lead = (verbs) => new RegExp(`^\\s*${polite}${any(verbs)}\\b`, "i"), word = (words) => new RegExp(`\\b${any(words)}\\b`, "i"), TEST, RENAME, RENAME_LEAD, TEST_LEAD, DEBUG_LEAD, WHY_DEBUG, EDIT_LEAD, REVIEW, LOOKUP_LEAD, sym = (words) => new RegExp(`\\b${any(words)}\\b`, "i"), MEASURE, HARD_DEBUG, SOFT_DEBUG, SYMPTOM, STATEMENT, WEAK_DEBUG, EDIT;
var init_vocab = __esm(() => {
  TEST = word(["tests?", "specs?", "coverage"]);
  RENAME = word(["rename", "change the name of"]);
  RENAME_LEAD = lead(["rename", "change the name of"]);
  TEST_LEAD = lead(["cover", "verify", "assert", "mock", "stub", "test"]);
  DEBUG_LEAD = lead(["investigate", "debug", "diagnose", "troubleshoot", "reproduce", "look into", "figure out", "find out why", "track(?:ing)? down", "hunt(?:ing)? down", "chase"]);
  WHY_DEBUG = lead(["why\\s+(?:is|are|do|does|did|can|could|won't|doesn't|isn't|aren't)"]);
  EDIT_LEAD = lead(["add", "implement", "create", "write", "make", "support", "improve", "extend", "use", "convert", "cache", "increase", "decrease", "wire", "split", "default", "send", "throttle", "debounce", "enable", "disable", "switch", "validate", "expose", "inline", "tighten", "show(?! me)", "limit", "round", "sort", "handle", "document", "allow", "move", "extract", "rewrite", "refactor", "remove", "delete", "replace", "update", "change", "modify", "simplify", "optimi[sz]e", "clean", "bump", "upgrade", "set", "apply", "introduce", "migrate", "port", "include", "require", "prevent", "ensure", "restrict", "reduce", "reorder", "group", "merge", "combine", "hide", "display", "render", "print", "format", "normali[sz]e", "escape", "sanitize", "paginate", "log", "read", "load", "store", "persist", "wrap", "pass", "return", "throw", "rework", "rename the", "turn", "let", "prefix", "accept", "truncate", "trim", "strip", "lowercase", "uppercase", "capitali[sz]e", "append", "prepend", "flatten", "dedupe", "deduplicate", "parse", "serialize", "redact", "mask", "rotate", "generate", "emit", "stop", "skip", "drop", "treat", "fall back", "default to", "cap", "swap", "pin", "bound"]);
  REVIEW = word(["review", "uncommitted", "my changes", "working tree", "diff", "patch", "prs?", "pull request", "staged", "what (?:i |we )?(?:changed|modified|touched)", "(?:i|we) (?:changed|modified|touched|edited)", "changed since", "what (?:files |changes )?(?:did )?(?:i|we) (?:change|modify|touch|edit)", "modified today", "(?:safe|ready|good|ok) to (?:merge|ship|release|deploy|land)", "feedback on (?:this|my)"]);
  LOOKUP_LEAD = lead(["where", "what", "which", "who", "how (?:does|is|are|do (?:i|we)|big|many|much)", "show me", "tell me", "walk me", "explain", "describe", "summari[sz]e", "overview", "list", "find", "locate", "trace", "see how", "is there", "are there", "does", "do we", "can you explain", "why was"]);
  MEASURE = sym([
    "off by (?:a|an|one|two|three|four|five|\\d+|some|several)\\b",
    "(?:short|over|under|out) by",
    "drift(?:s|ed|ing)?",
    "climb(?:s|ed|ing)?",
    "spike(?:s|d)?",
    "creep(?:s|ing)?",
    "crept",
    "expire(?:s|d|ing)?\\s+(?:immediately|instantly|early|too soon|right away)",
    "come out (?:stretched|blurry|distorted|squashed|wrong|short|empty|black|blank)",
    "stretched",
    "distorted",
    "blurry",
    "squashed",
    "truncated",
    "cut off",
    "double (?:charges?|charged|charging|bookings?|submits?|emails?|entries|rows)",
    "twice as (?:long|slow|fast|much|many|big)",
    "half as (?:long|fast|much|many|big)",
    "runs? (?:fast|slow|late|early)",
    "running (?:fast|slow|late|early|behind)",
    "reset(?:s|ting)? on every",
    "grows? until",
    "climbs? until"
  ]);
  HARD_DEBUG = sym(["stack ?trace", "crash(?:es|ing)?", "exceptions?", "segfault", "panic", "nan", "null pointer", "fail(?:s|ing|ed|ures?)?", "broken", "not working", "regression", "hangs?", "freez(?:es|ing)", "leaks?", "race condition", "stack overflow", "unhandled", "off by one", "does nothing", "do nothing", "nothing happens", "doesn't", "does not", "won't", "can't", "cannot", "twice", "duplicates?", "breaks?", "broke", "typeerror", "referenceerror", "\\w*error:"]);
  SOFT_DEBUG = sym(["timeouts?", "intermittent", "flaky", "stale", "disconnects?", "wrong", "incorrect", "unexpected", "keeps? \\w+ing", "memory usage", "[45]\\d\\d", "red"]);
  SYMPTOM = sym(["never", "nothing", "silently", "dropped", "skips?", "skipped", "disappear(?:s|ed)?", "flash(?:es)?", "backwards", "chokes?", "died", "dies", "dead", "deadlock", "undefined", "exit code", "\\w+Error", "sometimes", "occasionally", "empty", "no results", "slow(?:er)?", "late", "missing", "lost", "stuck", "terminates?", "another user's", "wrong"]);
  STATEMENT = new RegExp("^\\s*(?:the|a|an|some|my|our|this|that|these|those|it|they|users?|customers?|clients?|people|everyone|nobody|no one|all|every|sometimes|when|after|if|on)\\b", "i");
  WEAK_DEBUG = word(["bugs?", "errors?", "exceptions?"]);
  EDIT = word(["add", "change", "update", "implement", "fix", "refactor", "remove", "delete", "replace", "create", "write", "make", "modify", "support", "move", "optimi[sz]e", "clean up", "bump", "upgrade", "rewrite", "extract", "rework", "simplify"]);
});

// src/lane/classify.ts
function classify(goal) {
  if (REVIEW.test(goal))
    return "review";
  if (RENAME_LEAD.test(goal))
    return "rename";
  if (TEST_LEAD.test(goal))
    return "test";
  if (DEBUG_LEAD.test(goal))
    return "debug";
  if (EDIT_LEAD.test(goal))
    return TEST.test(goal) ? "test" : "edit";
  if (RENAME.test(goal))
    return "rename";
  if (WHY_DEBUG.test(goal))
    return "debug";
  if (LOOKUP_LEAD.test(goal))
    return "lookup";
  if (MEASURE.test(goal))
    return "debug";
  if (HARD_DEBUG.test(goal))
    return "debug";
  if (SOFT_DEBUG.test(goal))
    return "debug";
  if (SYMPTOM.test(goal))
    return "debug";
  if (STATEMENT.test(goal) && goal.trim().split(/\s+/).length >= 5)
    return "debug";
  if (WEAK_DEBUG.test(goal))
    return "debug";
  if (TEST.test(goal))
    return "test";
  return EDIT.test(goal) ? "edit" : "lookup";
}
var init_classify = __esm(() => {
  init_vocab();
});

// src/lane/lanes.ts
var read = (t) => `tome_slice ${t}  \u2192 body + h:hash`, CHECK = "tome_check test  \u2192 PASS, or the first failures and their symbols", edit = (t) => `tome_edit ${t} body=<new body> expect=<h:hash>  (or tome_replace for a one-line change)`, LANES;
var init_lanes = __esm(() => {
  LANES = {
    lookup: { id: "lookup", effort: "low", tier: "small", budget: 600, next: (t) => ["answer from the context above", `body needed? ${read(t)}`] },
    edit: { id: "edit", effort: "low", tier: "small", budget: 900, next: (t) => [read(t), edit(t), CHECK] },
    rename: { id: "rename", effort: "low", tier: "small", budget: 700, next: (t) => ["tome_refs <old>  \u2192 every use", "tome_rename from=<old> to=<new>  (dry run), then again with apply=true", `defined at ${t}`] },
    debug: { id: "debug", effort: "medium", tier: "mid", budget: 1200, next: (t) => [read(t), "find the faulty line, then " + edit(t), CHECK] },
    test: { id: "test", effort: "low", tier: "small", budget: 900, next: (t) => [`tome_diff  \u2192 tests that cover a change`, read(t), CHECK] },
    review: { id: "review", effort: "medium", tier: "mid", budget: 1500, next: () => ["tome_diff  \u2192 changed symbols, importers, tests to run"] }
  };
});

// src/lane/task.ts
function namesSymbol(root, goal) {
  const snap = loadSnapshot(root);
  const names2 = new Set(Object.values(snap?.symbols ?? {}).map((s) => s.name.slice(s.name.lastIndexOf(".") + 1)));
  return (goal.match(/[A-Za-z_$][\w$]*/g) ?? []).some((w) => w.length > 3 && names2.has(w) && !VERBS.test(w));
}
function symbolRefs(root, goal, focus) {
  const direct = focus.filter((f) => f.includes(":"));
  if (direct.length)
    return direct;
  const snap = loadSnapshot(root);
  if (!snap)
    return focus;
  const tokens = queryTokens((goal.match(/[A-Za-z0-9_$]+/g) ?? []).filter((w2) => !VERBS.test(w2)).join(" "));
  const w = idfWeights(buildIndex(snap), tokens);
  const inFocus = Object.entries(snap.symbols).filter(([, s]) => focus.includes(s.path));
  const scored = inFocus.map(([k, s]) => ({ k, sc: symbolScore(s.name, tokens, w), span: s.end - s.start }));
  const hit = scored.filter((x) => x.sc > 0).sort((a, b) => b.sc - a.sc || a.span - b.span || a.k.localeCompare(b.k));
  const refs = (hit.length ? hit : scored).map((x) => x.k);
  return refs.length ? refs : focus;
}
function runTask(root, goal, maxTokens) {
  const lane = LANES[classify(goal)];
  const mat = materialize(root, { query: goal, maxTokens: maxTokens ?? (namesSymbol(root, goal) ? Math.min(lane.budget, NAMED_BUDGET) : lane.budget) });
  if (!mat)
    return null;
  const refs = symbolRefs(root, goal, mat.position.focus);
  const choices = saveChoices(root, refs);
  const top = choices.A ?? "<path:symbol>";
  const pick = Object.entries(choices).map(([k, v]) => `${k}) ${v}`).join("  ");
  const next = [...lane.next(top), ...pick ? [`pick by letter: ${pick}`] : []];
  return { lane: lane.id, effort: lane.effort, tier: lane.tier, usedTokens: mat.usedTokens, context: mat.context, choices, next };
}
function formatTask(r) {
  return [r.context, "", `# lane: ${r.lane} | effort: ${r.effort} | model: ${r.tier} | ${r.usedTokens} tok`, ...r.next.map((n) => `next: ${n}`)].join(`
`);
}
var NAMED_BUDGET = 250, VERBS;
var init_task = __esm(() => {
  init_focus();
  init_store();
  init_query();
  init_score();
  init_classify();
  init_lanes();
  init_choices();
  VERBS = /^(add|change|update|implement|fix|refactor|remove|delete|replace|create|write|make|modify|support|move|rename|test|tests|bug|error|the|for|and|with|from|into)$/;
});

// src/core/confine.ts
import { statSync as statSync6, realpathSync as realpathSync4 } from "fs";
import { resolve as resolve3, relative as relative4, isAbsolute as isAbsolute4 } from "path";
function confine(root, path2) {
  if (!path2 || path2.includes("\x00"))
    return { ok: false, error: "invalid-path" };
  const abs = resolve3(root, path2);
  const rel = relative4(resolve3(root), abs);
  if (rel.startsWith("..") || isAbsolute4(rel))
    return { ok: false, error: "outside-root" };
  try {
    const real = relative4(realpathSync4(root), realpathSync4(abs));
    if (real.startsWith("..") || isAbsolute4(real))
      return { ok: false, error: "outside-root" };
    if (!statSync6(abs).isFile())
      return { ok: false, error: "not-a-file" };
  } catch {
    return { ok: false, error: "missing-file" };
  }
  return { ok: true, abs };
}
var init_confine = () => {};

// src/edit/template.ts
function interpolations(text) {
  let out = "";
  const skipString = (i, q) => {
    for (i++;i < text.length && text[i] !== `
`; i++) {
      if (text[i] === "\\")
        i++;
      else if (text[i] === q)
        return i + 1;
    }
    return i;
  };
  const template = (start) => {
    let i = start;
    while (i < text.length) {
      if (text[i] === "\\") {
        i += 2;
        continue;
      }
      if (text[i] === "`")
        return i + 1;
      if (text[i] === "$" && text[i + 1] === "{") {
        let depth = 1;
        i += 2;
        while (i < text.length && depth > 0) {
          const c = text[i];
          if (c === "`") {
            i = template(i + 1);
            continue;
          }
          if (c === '"' || c === "'") {
            i = skipString(i, c);
            continue;
          }
          if (c === "{")
            depth++;
          if (c === "}" && --depth === 0) {
            i++;
            break;
          }
          out += c;
          i++;
        }
        if (depth > 0)
          out += "{";
        continue;
      }
      i++;
    }
    return i;
  };
  for (let i = 0;i < text.length; ) {
    const c = text[i];
    if (c === "`")
      i = template(i + 1);
    else if (c === '"' || c === "'")
      i = skipString(i, c);
    else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== `
`)
        i++;
    } else if (c === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      i = e < 0 ? text.length : e + 2;
    } else
      i++;
  }
  return out;
}

// src/edit/balance.ts
import { extname as extname3 } from "path";
function balance(path2, content) {
  const ext = extname3(path2).toLowerCase();
  const text = (maskedLinesFor(path2, content) ?? content.split(`
`)).join(`
`) + (TEMPLATES.has(ext) ? `
${interpolations(content)}` : "");
  const n = (open, close) => text.split(open).length - text.split(close).length;
  const parity = (q) => QUOTE_PAIRS.has(ext) ? (text.split(q).length - 1) % 2 : 0;
  return [n("(", ")"), n("[", "]"), n("{", "}"), parity('"'), parity("'"), parity("`")];
}
var QUOTE_PAIRS, TEMPLATES, MARKER, sameBalance = (path2, before, after) => balance(path2, before).join() === balance(path2, after).join() && (MARKER.test(after) ? MARKER.test(before) : true);
var init_balance = __esm(() => {
  init_lang();
  QUOTE_PAIRS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".cs", ".c", ".h", ".cc", ".cpp", ".hpp", ".php", ".kt"]);
  TEMPLATES = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
  MARKER = /^(?:<{7}|={7}|>{7})(?: |$)/m;
});

// src/edit/syntax.ts
import { spawnSync } from "child_process";
import { extname as extname4 } from "path";
function syntaxError(path2, text) {
  const ext = extname4(path2).toLowerCase();
  const loader = BUN_LOADER[ext];
  if (loader && typeof Bun !== "undefined") {
    try {
      new Bun.Transpiler({ loader }).transformSync(text);
      return null;
    } catch (e) {
      const m = e?.errors?.[0] ?? e;
      return `${m?.position ? `line ${m.position.line}: ` : ""}${String(m?.message ?? e).split(`
`)[0]}`;
    }
  }
  const t = TOOLS2[ext];
  if (!t)
    return null;
  const r = spawnSync(t[0], t[1], { input: text, encoding: "utf8", timeout: 5000 });
  if (r.error || r.status === null)
    return null;
  return r.status === 0 ? null : (r.stderr || r.stdout).split(`
`).find((l) => l.trim()) ?? "syntax error";
}
var BUN_LOADER, TOOLS2;
var init_syntax = __esm(() => {
  BUN_LOADER = { ".ts": "ts", ".tsx": "tsx", ".js": "js", ".jsx": "jsx", ".mjs": "js", ".cjs": "js" };
  TOOLS2 = {
    ".py": ["python3", ["-c", "import ast,sys; ast.parse(sys.stdin.read())"]],
    ".rb": ["ruby", ["-c"]],
    ".go": ["gofmt", ["-e"]]
  };
});

// src/edit/syntax-cc.ts
import { spawnSync as spawnSync2 } from "child_process";
import { mkdtempSync, writeFileSync as writeFileSync3, rmSync as rmSync2 } from "fs";
import { tmpdir } from "os";
import { basename as basename2, extname as extname5, join as join15 } from "path";
function syntaxErrorCount(path2, text) {
  const ext = extname5(path2).toLowerCase(), tool = TOOL[ext];
  if (!tool)
    return null;
  const dir = mkdtempSync(join15(tmpdir(), "tome-syn-"));
  try {
    const file2 = join15(dir, basename2(path2));
    writeFileSync3(file2, text);
    const [cmd, args] = tool(file2);
    const r = spawnSync2(cmd, args, { encoding: "utf8", timeout: 1e4 });
    if (r.error || r.status === null)
      return null;
    return `${r.stderr}
${r.stdout}`.split(`
`).filter((l) => !/^No syntax errors/i.test(l) && /error/i.test(l) && SYNTAX.test(l)).length;
  } finally {
    rmSync2(dir, { recursive: true, force: true });
  }
}
var SYNTAX, C = (std, lang) => ["gcc", ["-fsyntax-only", "-x", lang, ...std ? [std] : [], "-w"]], TOOL;
var init_syntax_cc = __esm(() => {
  SYNTAX = /expected|unexpected|unclosed|unterminated|illegal start|not a statement|reached end of file|unmatched|invalid token|stray|parse error|syntax error|unknown start of token|mismatched/i;
  TOOL = {
    ".java": (f) => ["javac", ["-proc:none", "-Xmaxerrs", "500", "-d", join15(f, ".."), f]],
    ".c": (f) => [C("", "c")[0], [...C("", "c")[1], f]],
    ".cc": (f) => ["g++", ["-fsyntax-only", "-w", f]],
    ".cpp": (f) => ["g++", ["-fsyntax-only", "-w", f]],
    ".rs": (f) => ["rustc", ["--emit=metadata", "--crate-type=lib", "--out-dir", join15(f, ".."), f]],
    ".php": (f) => ["php", ["-l", f]]
  };
});

// src/edit/syntax-tree.ts
import { spawnSync as spawnSync3 } from "child_process";
import { extname as extname6 } from "path";
function treeSyntaxError(path2, text) {
  const lang = LANG2[extname6(path2).toLowerCase()];
  if (!lang)
    return null;
  const r = spawnSync3("python3", ["-c", CHECK2, lang], { input: text, encoding: "utf8", timeout: 5000 });
  if (r.error || r.status === null)
    return null;
  return r.status === 0 ? null : (r.stderr || r.stdout).split(`
`).find((l) => l.trim()) ?? "syntax error";
}
var LANG2, CHECK2 = `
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
var init_syntax_tree = __esm(() => {
  LANG2 = { ".cs": "csharp", ".kt": "kotlin", ".kts": "kotlin", ".swift": "swift" };
});

// src/edit/guard.ts
function refuse(path2, before, after) {
  if (!sameBalance(path2, before, after))
    return "brackets/quotes do not balance with the old code";
  if (syntaxError(path2, before) === null) {
    const e = syntaxError(path2, after);
    if (e)
      return `the result has a syntax error (${e})`;
  }
  if (treeSyntaxError(path2, before) === null) {
    const e = treeSyntaxError(path2, after);
    if (e)
      return `the result has a syntax error (${e})`;
  }
  const b = syntaxErrorCount(path2, before);
  if (b !== null) {
    const a = syntaxErrorCount(path2, after);
    if (a !== null && a > b)
      return `the result adds ${a - b} syntax error(s) the compiler front end reports`;
  }
  return null;
}
var init_guard = __esm(() => {
  init_balance();
  init_syntax();
  init_syntax_cc();
  init_syntax_tree();
});

// src/edit/locate.ts
import { readFileSync as readFileSync11 } from "fs";
function locate(root, ref) {
  const i = ref.lastIndexOf(":");
  if (i <= 0)
    return fail("ref must be path:symbol");
  const path2 = ref.slice(0, i), name = ref.slice(i + 1);
  const c = confine(root, path2);
  if (!c.ok)
    return fail(c.error, path2);
  const content = readFileSync11(c.abs, "utf8");
  const syms = extractSymbolsFor(path2, content);
  const found = symbolCandidates(syms, name);
  if (!found.length)
    return fail(`symbol-not-found: ${name}`, path2);
  if (found.length > 1)
    return fail(`ambiguous: ${name} at lines ${found.map((s) => s.start).join(",")}; use Class.method`, path2);
  return { path: path2, abs: c.abs, content, eol: content.includes(`\r
`) ? `\r
` : `
`, lines: content.split(/\r?\n/), t: found[0], syms };
}
var isFail = (x) => ("ok" in x);
var init_locate = __esm(() => {
  init_confine();
  init_lang();
  init_slice();
  init_ack();
});

// src/edit/edit.ts
import { readFileSync as readFileSync12, statSync as statSync7, chmodSync as chmodSync2 } from "fs";
function save(abs, text) {
  const mode = statSync7(abs).mode & 511;
  writeAtomic(abs, text);
  chmodSync2(abs, mode);
}
function editSymbol(root, ref, body2, expect) {
  const at5 = locate(root, ref);
  if (isFail(at5))
    return at5;
  const path2 = at5.path, name = ref.slice(ref.lastIndexOf(":") + 1);
  if (!body2.trim())
    return fail("empty body refused; to remove code use tome_delete", path2);
  const { t, lines: lines2, content, eol } = at5;
  const old = lines2.slice(t.start - 1, t.end);
  const was = hashText(old.join(`
`));
  if (expect && expect.replace(/^h:/, "") !== was)
    return fail(`stale: ${name} changed since read (now h:${was}); slice it again`, path2);
  const next = body2.replace(/\r?\n$/, "").split(/\r?\n/);
  const out = [...lines2.slice(0, t.start - 1), ...next, ...lines2.slice(t.end)].join(`
`);
  const after = extractSymbolsFor(path2, out).filter((s) => s.name === t.name);
  if (after.length !== 1)
    return fail(`rolled back: edit breaks the structure of ${name} (declaration missing or duplicated); nothing written`, path2);
  const why = refuse(path2, content, out);
  if (why)
    return fail(`rolled back: ${why}; nothing written`, path2);
  save(at5.abs, out.split(`
`).join(eol));
  return ack("edit", path2, t.name, [t.start, t.end], [after[0].start, after[0].end], Math.max(0, next.length - old.length), Math.max(0, old.length - next.length), hashText(next.join(`
`)));
}
function replaceText(root, path2, old, repl, force = false) {
  const c = confine(root, path2);
  if (!c.ok)
    return fail(c.error, path2);
  if (!old)
    return fail("old text is empty", path2);
  const content = readFileSync12(c.abs, "utf8");
  const n = content.split(old).length - 1;
  if (n === 0)
    return fail("old text not found; copy it exactly from tome_slice", path2);
  if (n > 1)
    return fail(`old text occurs ${n} times; add surrounding lines to make it unique`, path2);
  const at5 = content.indexOf(old);
  const line = content.slice(0, at5).split(`
`).length;
  const span = old.split(`
`).length, now = repl.split(`
`).length;
  const out = content.slice(0, at5) + repl + content.slice(at5 + old.length);
  const why = force || !isCode(path2) ? null : refuse(path2, content, out);
  if (why)
    return fail(`rolled back: ${why}; replace whole balanced pieces, use tome_edit for a symbol, or pass force`, path2);
  save(c.abs, out);
  return ack("replace", path2, undefined, [line, line + span - 1], [line, line + now - 1], Math.max(0, now - span), Math.max(0, span - now), hashText(repl));
}
var init_edit = __esm(() => {
  init_confine();
  init_lang();
  init_fsutil();
  init_ack();
  init_guard();
  init_locate();
});

// src/ops/block.ts
function blockMap(masked, first) {
  const out = new Array(masked.length).fill(null);
  const stack = [], ranges = [], owner = masked.map(() => []);
  masked.forEach((line, i) => {
    for (const c of line) {
      if (c === "{")
        stack.push(i);
      else if (c === "}" && stack.length) {
        const o = stack.pop();
        ranges.push([o, i]);
      }
    }
    owner[i] = [...stack];
  });
  masked.forEach((_, i) => {
    let best = null;
    for (const r of ranges)
      if (r[0] <= i && r[1] >= i && (!best || r[1] - r[0] < best[1] - best[0]))
        best = r;
    out[i] = best ? [best[0] + first, best[1] + first] : null;
  });
  return out;
}
function arrowRange(masked, idx, first) {
  if (!/=>\s*\{/.test(masked[idx]) && !/=>\s*$/.test(masked[idx]))
    return [idx + first, idx + first];
  let depth = 0, started = false;
  for (let i = idx;i < masked.length; i++) {
    for (const c of masked[i].slice(i === idx ? masked[i].search(/=>/) : 0)) {
      if (c === "{") {
        depth++;
        started = true;
      } else if (c === "}")
        depth--;
    }
    if (started && depth <= 0)
      return [idx + first, i + first];
  }
  return [idx + first, masked.length - 1 + first];
}

// src/ops/shadow.ts
import { extname as extname7 } from "path";
function declPatterns(ext, n) {
  if (PY.has(ext))
    return [new RegExp(`^\\s*${w(n)}\\s*(?:[:+\\-*/|&]?=)(?!=)`, "m"), new RegExp(`\\bfor\\s+[\\w,\\s()]*${w(n)}[\\w,\\s()]*\\bin\\b`), new RegExp(`\\bas\\s+${w(n)}`), new RegExp(`\\blambda\\s+${w(n)}\\b`)];
  const out = [
    new RegExp(`\\b(?:const|let|var|val|auto)\\s+(?:mut\\s+)?${w(n)}`),
    new RegExp(`\\b(?:const|let|var)\\s*[{\\[][^=;]*${w(n)}(?!\\s*:)[^=;]*[}\\]]\\s*=`),
    new RegExp(`\\bcatch\\s*\\(\\s*${w(n)}`),
    new RegExp(`\\b(?:function|class)\\s+${w(n)}`),
    new RegExp(`${w(n)}\\s*:=`),
    new RegExp(`\\b[A-Z][\\w<>\\[\\],.?]*\\s+${w(n)}\\s*[=;,)]`)
  ];
  if (BRACE.has(ext))
    out.push(new RegExp(`\\bvar\\s+${w(n)}\\b`), new RegExp(`(?:^|[,(\\s])${w(n)}\\s*:=`), new RegExp(`\\b(?:int|long|double|float|boolean|byte|char|short|string|bool|object|decimal|dynamic)\\s+${w(n)}\\b`));
  return out;
}
function bindsParam(header2, n, ext) {
  if (new RegExp(`(?:=|\\()\\s*(?:async\\s+)?${w(n)}\\s*=>`).test(header2))
    return true;
  const open = header2.indexOf("("), close = header2.indexOf(")", open), segs = (open < 0 ? "" : header2.slice(open + 1, close < 0 ? undefined : close)).split(",");
  return segs.some((seg) => {
    const s = seg.trim().replace(/[)\]]+$/, "");
    if (/^[{[]/.test(s))
      return new RegExp(`${w(n)}(?!\\s*:)`).test(s);
    if (TYPED.has(ext))
      return /([A-Za-z_$][\w$]*)\s*$/.exec(s.split("=")[0].trim())?.[1] === n;
    return /^(?:\.\.\.|\*\*?|(?:public|private|protected|readonly|final)\s+)*([A-Za-z_$][\w$]*)/.exec(s)?.[1] === n;
  });
}
function shadowRanges(path2, text, masked, name) {
  const ext = extname7(path2).toLowerCase(), decls = declPatterns(ext, name), out = [];
  const syms = extractSymbolsFor(path2, text);
  for (const s of syms) {
    if (s.kind !== "fn" && s.kind !== "method" || s.name.slice(s.name.lastIndexOf(".") + 1) === name)
      continue;
    const lines2 = masked.slice(s.start - 1, s.end), body2 = lines2.join(`
`);
    if (PY.has(ext) && new RegExp(`\\b(?:global|nonlocal)\\s+[^\\n]*${w(name)}`).test(body2))
      continue;
    const head = lines2.slice(0, Math.max(1, Math.min(4, lines2.findIndex((l) => l.includes("{")) + 1 || 4))).join(" "), param = bindsParam(head, name, ext);
    if (!param && !decls.some((re) => re.test(body2)) && !(JS.has(ext) && arrowRe(name).test(body2)))
      continue;
    if (param)
      out.push([s.start, s.end]);
    else if (JS.has(ext))
      out.push(...narrowJs(lines2, s.start, name, decls, body2));
    else if (BRACE.has(ext))
      out.push(...narrowBrace(lines2, s.start, decls));
    else if (PY.has(ext))
      out.push(...narrowPy(lines2, s.start, name, decls));
    else
      out.push([s.start, s.end]);
  }
  out.push(...classFields(syms, masked, ext, name));
  return out;
}
function narrowJs(lines2, start, name, decls, body2) {
  const block = new RegExp(`\\b(?:const|let)\\s+${w(name)}`), arrow = arrowRe(name);
  const rest = decls.filter((re) => !re.source.startsWith("\\b(?:const|let|var|val|auto)") && re.test(body2));
  const bare = lines2.map((l) => l.replace(block, "").replace(arrow, ""));
  if (rest.some((re) => re.test(bare.join(`
`))) || /\bvar\s/.test(body2) && new RegExp(`\\bvar\\s+${w(name)}`).test(body2))
    return [[start, start + lines2.length - 1]];
  const map = blockMap(lines2, start), out = [];
  lines2.forEach((l, i) => {
    if (block.test(l))
      out.push(map[i] ?? [start, start + lines2.length - 1]);
    else if (arrow.test(l))
      out.push(arrowRange(lines2, i, start));
  });
  return out;
}
function narrowBrace(lines2, start, decls) {
  const map = blockMap(lines2, start), out = [], header2 = /^\s*(?:if|for|switch)\b[^;{]*(?::=|\bvar\s|\b(?:int|string|bool|long|double|float)\s)/;
  lines2.forEach((l, i) => {
    if (decls.some((re) => re.test(l)))
      out.push(header2.test(l) ? [start, start + lines2.length - 1] : map[i] ?? [start, start + lines2.length - 1]);
  });
  return out;
}
function narrowPy(lines2, start, name, decls) {
  const scopes = pyScopes(lines2, start), inner = new RegExp(`\\blambda\\b[^\\n]*${w(name)}|[\\{\\[][^\\n]*\\bfor\\s+${w(name)}\\s+in\\b`), out = [];
  lines2.forEach((l, i) => {
    if (decls.some((re) => re.test(l)))
      out.push(inner.test(l) ? [start + i, start + i] : scopes[i] ?? [start, start + lines2.length - 1]);
  });
  return out;
}
function pyScopes(lines2, first) {
  const out = new Array(lines2.length).fill(null), stack = [];
  lines2.forEach((l, i) => {
    if (!l.trim())
      return;
    const indent = l.length - l.trimStart().length;
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      const s = stack.pop(), end = i - 1;
      for (let k = s.from;k <= end; k++)
        if (!out[k])
          out[k] = [first + s.from, first + end];
    }
    if (/^\s*(?:async\s+)?(?:def|class)\s+\w/.test(l))
      stack.push({ indent, from: i });
  });
  while (stack.length) {
    const s = stack.pop();
    for (let k = s.from;k < lines2.length; k++)
      if (!out[k])
        out[k] = [first + s.from, first + lines2.length - 1];
  }
  return out;
}
function classFields(syms, lines2, ext, name) {
  const field = PY.has(ext) ? new RegExp(`^\\s*${w(name)}\\s*(?::[^=]+)?=(?!=)`) : GO.has(ext) ? new RegExp(`^\\s*${w(name)}\\s*(?:,|[\\w.*\\[\\]])`) : new RegExp(`^\\s*(?:[\\w.]+\\s+)*${w(name)}\\s*(?:=|;|,|\\{|$)`);
  const member2 = new RegExp(`\\.\\s*${w(name)}\\b`), out = [];
  for (const c of syms.filter((s) => s.kind === "class")) {
    const body2 = lines2.slice(c.start - 1, c.end), decl = body2.findIndex((l, i) => field.test(l) && !syms.some((m) => (m.kind === "fn" || m.kind === "method") && c.start + i >= m.start && c.start + i <= m.end));
    if (decl < 0)
      continue;
    if (PY.has(ext) || GO.has(ext)) {
      out.push([c.start + decl, c.start + decl]);
      lines2.forEach((l, i) => {
        if (member2.test(l))
          out.push([i + 1, i + 1]);
      });
    } else
      out.push([c.start, c.end]);
  }
  return out;
}
var JS, PY, GO, BRACE, TYPED, w = (n) => `(?<![\\w$])${n.replace(/\$/g, "\\$")}(?![\\w$])`, arrowRe = (n) => new RegExp(`(?:\\(|,|\\s)\\s*${w(n)}\\s*(?:,[^)]*)?\\)?\\s*=>`);
var init_shadow = __esm(() => {
  init_lang();
  JS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
  PY = new Set([".py"]);
  GO = new Set([".go"]);
  BRACE = new Set([".java", ".cs", ".go"]);
  TYPED = new Set([".java", ".cs", ".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx", ".ipp"]);
});

// src/ops/scan-file.ts
function hits(path2, text, name, all) {
  const raw = text.split(`
`);
  const masked = maskedLinesFor(path2, text);
  const re = wordRe(name);
  const code = raw.map((l, i) => [...(masked?.[i] ?? l).matchAll(re)].map((m) => m.index));
  let shadowed = 0;
  if (!all)
    for (const [a, b] of shadowRanges(path2, text, masked ?? raw, name))
      for (let i = a - 1;i < b; i++) {
        shadowed += code[i].length;
        code[i] = [];
      }
  return { raw, code, all: raw.map((l) => [...l.matchAll(re)].length), shadowed };
}
function scanFile(path2, text, name, all = false) {
  const h = hits(path2, text, name, all);
  const lines2 = [], skippedLines = [];
  let count = 0, skipped = 0;
  h.raw.forEach((_, i) => {
    const c = all ? h.all[i] : h.code[i].length;
    if (c) {
      lines2.push(i + 1);
      count += c;
    }
    const s = all ? 0 : h.all[i] - h.code[i].length;
    if (s > 0) {
      skipped += s;
      skippedLines.push(i + 1);
    }
  });
  return { lines: lines2, count, skipped: skipped - h.shadowed, skippedLines, shadowed: h.shadowed };
}
function rewriteFile(path2, text, name, to, all = false) {
  if (all)
    return text.replace(wordRe(name), to);
  const h = hits(path2, text, name, all);
  return h.raw.map((l, i) => h.code[i].reduceRight((s, at5) => s.slice(0, at5) + to + s.slice(at5 + name.length), l)).join(`
`);
}
var IDENT2, memberName = (name) => name.slice(name.lastIndexOf(".") + 1), wordRe = (name) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
var init_scan_file = __esm(() => {
  init_lang();
  init_shadow();
  IDENT2 = /^[A-Za-z_$][\w$]*$/;
});

// src/ops/refs.ts
import { readFileSync as readFileSync13 } from "fs";
import { join as join16 } from "path";
function scanRefs(root, name, all = false) {
  const snap = loadSnapshot(root);
  if (!snap || !IDENT2.test(name))
    return null;
  const out = [];
  for (const [path2, node] of Object.entries(snap.tree)) {
    if (node.kind !== "file")
      continue;
    let text;
    try {
      text = readFileSync13(join16(root, path2), "utf8");
    } catch {
      continue;
    }
    if (text.length > MAX_BYTES2 || text.includes("\x00") || !text.includes(name))
      continue;
    const r = scanFile(path2, text, name, all);
    if (!r.count && !r.skipped && !r.shadowed)
      continue;
    const defs = extractSymbolsFor(path2, text).filter((s) => s.name.slice(s.name.lastIndexOf(".") + 1) === name).map((s) => s.start);
    out.push({ path: path2, ...r, defs });
  }
  return out.sort((a, b) => Number(!!b.defs.length) - Number(!!a.defs.length) || b.count - a.count || a.path.localeCompare(b.path));
}
function formatRefs(name, files, max = 25) {
  const used = files.filter((f) => f.count);
  const total = used.reduce((n, f) => n + f.count, 0), skipped = files.reduce((n, f) => n + f.skipped, 0), local = files.reduce((n, f) => n + f.shadowed, 0);
  const defs = files.flatMap((f) => f.defs.map((d) => `${f.path}:${d}`));
  const rows = used.slice(0, max).map((f) => `${f.path}: ${f.lines.slice(0, 12).join(",")}${f.lines.length > 12 ? ",\u2026" : ""} (${f.count})`);
  return [
    `${name}: ${total} uses in ${used.length} files${skipped ? `; ${skipped} more in strings/comments/templates` : ""}${local ? `; ${local} in functions that redefine ${name} locally` : ""}${skipped || local ? " (--all to include)" : ""}`,
    ...defs.length ? [`defined: ${defs.slice(0, 4).join(" ")}`] : [],
    ...rows,
    ...used.length > max ? [`\u2026 ${used.length - max} more files`] : []
  ].join(`
`);
}
var MAX_BYTES2 = 1e6;
var init_refs = __esm(() => {
  init_store();
  init_lang();
  init_scan_file();
  init_scan_file();
});

// src/edit/insert.ts
function insertAfter(root, ref, body2) {
  const at5 = locate(root, ref);
  if (isFail(at5))
    return at5;
  if (!body2.trim())
    return fail("empty body refused", at5.path);
  const add = ["", ...body2.replace(/\r?\n$/, "").split(/\r?\n/)];
  const out = [...at5.lines.slice(0, at5.t.end), ...add, ...at5.lines.slice(at5.t.end)].join(`
`);
  const known = new Set(at5.syms.map((s) => `${s.name}@${s.kind}`));
  const fresh = extractSymbolsFor(at5.path, out).filter((s) => !known.has(`${s.name}@${s.kind}`));
  if (!fresh.length)
    return fail("rolled back: the new code declares no new symbol; nothing written", at5.path);
  const why = refuse(at5.path, at5.content, out);
  if (why)
    return fail(`rolled back: ${why}; nothing written`, at5.path);
  save(at5.abs, out.split(`
`).join(at5.eol));
  return ack("insert", at5.path, fresh[0].name, [at5.t.end, at5.t.end], [fresh[0].start, fresh[0].end], add.length - 1, 0, hashText(add.slice(1).join(`
`)));
}
function deleteSymbol(root, ref, force = false) {
  const at5 = locate(root, ref);
  if (isFail(at5))
    return at5;
  const { t, path: path2 } = at5;
  const uses = (scanRefs(root, memberName(t.name)) ?? []).flatMap((f) => f.lines.filter((l) => f.path !== path2 || l < t.start || l > t.end).map((l) => `${f.path}:${l}`));
  if (uses.length && !force)
    return fail(`still used at ${uses.slice(0, 5).join(" ")}${uses.length > 5 ? " \u2026" : ""}; change those first, or pass force`, path2);
  const blank = at5.lines[t.end]?.trim() === "" ? 1 : 0;
  const out = [...at5.lines.slice(0, t.start - 1), ...at5.lines.slice(t.end + blank)].join(`
`);
  const why = refuse(path2, at5.content, out);
  if (why)
    return fail(`rolled back: deleting it ${why}; nothing written`, path2);
  save(at5.abs, out.split(`
`).join(at5.eol));
  const n = t.end - t.start + 1 + blank;
  return ack("delete", path2, t.name, [t.start, t.end], [t.start, t.start], 0, n, hashText(at5.lines.slice(t.start - 1, t.end).join(`
`)));
}
var init_insert = __esm(() => {
  init_lang();
  init_refs();
  init_ack();
  init_guard();
  init_locate();
  init_edit();
});

// src/ops/locate.ts
function symbolAt(root, line) {
  const m = AT.exec(line);
  const snap = loadSnapshot(root);
  if (!m || !snap)
    return null;
  const path2 = m[1].replace(/^\.\//, "").replace(root + "/", "");
  const n = Number(m[2]);
  const hit = Object.values(snap.symbols).filter((s) => s.path === path2 && s.start <= n && n <= s.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
  return hit ? `${hit.path}:${hit.name}` : null;
}
var AT;
var init_locate2 = __esm(() => {
  init_store();
  AT = /([\w./@-]+\.[a-z]{1,4}):(\d+)/i;
});

// src/ops/detect-script.ts
import { existsSync as existsSync7, readFileSync as readFileSync14 } from "fs";
import { join as join17 } from "path";
function commandFor(root, script, runner) {
  if (json(join17(root, "package.json")).scripts?.[script])
    return { cmd: runner, args: ["run", script], via: "package.json" };
  try {
    if (new RegExp(`^${script}\\s*:`, "m").test(readFileSync14(join17(root, "Makefile"), "utf8")))
      return { cmd: "make", args: [script], via: "Makefile" };
  } catch {}
  for (const e of ECO)
    if (e.cmds[script] && e.file.some((f) => existsSync7(join17(root, f))))
      return { cmd: e.cmds[script][0], args: e.cmds[script].slice(1), via: e.name };
  return null;
}
var ECO, json = (p) => {
  try {
    return JSON.parse(readFileSync14(p, "utf8"));
  } catch {
    return {};
  }
};
var init_detect_script = __esm(() => {
  ECO = [
    { file: ["Cargo.toml"], name: "cargo", cmds: { test: ["cargo", "test", "-q"], check: ["cargo", "check"], typecheck: ["cargo", "check"], lint: ["cargo", "clippy"], build: ["cargo", "build"] } },
    { file: ["go.mod"], name: "go", cmds: { test: ["go", "test", "./..."], check: ["go", "vet", "./..."], typecheck: ["go", "vet", "./..."], lint: ["go", "vet", "./..."], build: ["go", "build", "./..."] } },
    { file: ["pyproject.toml", "pytest.ini", "setup.cfg", "tox.ini", "requirements.txt"], name: "python", cmds: { test: ["python3", "-m", "pytest", "-q"], typecheck: ["python3", "-m", "mypy", "."], lint: ["python3", "-m", "ruff", "check", "."] } }
  ];
});

// src/ops/check.ts
import { spawnSync as spawnSync4 } from "child_process";
function runCheck(root, script = "test", maxTokens = 300) {
  if (!SCRIPTS2.includes(script))
    return { ok: false, text: `script must be one of ${SCRIPTS2.join(", ")}` };
  const c = commandFor(root, script, projectInfo(root).runner);
  if (!c)
    return { ok: false, text: `no "${script}" script or standard command found (package.json, Makefile, Cargo.toml, go.mod, pytest)` };
  const t0 = Date.now();
  const r = spawnSync4(c.cmd, c.args, { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 20000000, env: { ...process.env, NO_COLOR: "1", CI: "1" } });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const lines2 = `${r.stdout ?? ""}
${r.stderr ?? ""}`.replace(ANSI, "").split(`
`).map((l) => l.trimEnd()).filter(Boolean);
  if (r.status === 0)
    return { ok: true, text: `PASS ${script} (${secs}s)` };
  const bad = [...new Set(lines2.filter((l) => BAD.test(l)))].slice(0, 10);
  const spots = [...new Set(bad.map((l) => symbolAt(root, l)).filter(Boolean))].slice(0, 4);
  const why = r.error ? `could not run: ${r.error.message}` : r.signal ? `killed by ${r.signal} (timeout?)` : `exit ${r.status}`;
  const body2 = [`FAIL ${script} ${why} (${secs}s)`, ...spots.length ? [`at: ${spots.join("  ")}`] : [], ...bad, "\u2026", ...lines2.slice(-6)].join(`
`);
  return { ok: false, text: clipToTokens(body2, maxTokens) };
}
var SCRIPTS2, BAD, ANSI;
var init_check = __esm(() => {
  init_render();
  init_locate2();
  init_detect_script();
  SCRIPTS2 = ["test", "typecheck", "check", "lint", "build"];
  BAD = /\b(fail(ed|ure|s)?|error|panic|exception|assert\w*)\b|\u2717|\u2718|\u00D7/i;
  ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
});

// src/edit/verify.ts
import { readFileSync as readFileSync15 } from "fs";
function withVerify(root, path2, run2, script = "typecheck") {
  const c = confine(root, path2);
  if (!c.ok)
    return run2();
  const before = readFileSync15(c.abs, "utf8");
  const r = run2();
  if (!r.ok)
    return r;
  const v = runCheck(root, script, 200);
  if (v.ok)
    return { ...r, text: `${r.text} verified:${script}` };
  if (/^(no "|script must)/.test(v.text) || v.text.includes("could not run"))
    return { ...r, text: `${r.text} (verify skipped: ${v.text.split(`
`)[0]})` };
  const after = readFileSync15(c.abs, "utf8");
  save(c.abs, before);
  if (!runCheck(root, script, 50).ok) {
    save(c.abs, after);
    return { ...r, text: `${r.text} (verify skipped: ${script} already failed before this edit)` };
  }
  return fail(`rolled back: ${script} fails after this edit:
${v.text}`, path2);
}
var init_verify = __esm(() => {
  init_confine();
  init_check();
  init_ack();
  init_edit();
});

// src/adapters/mcp/handlers-lane.ts
async function refresh(root, r) {
  if (!r.ok)
    return { error: r.text };
  if (detect(root).ready)
    await update({ root });
  return { ok: true, ack: r.text, hash: r.hash };
}
async function handleLaneTool(name, a, root) {
  if (name === "tome_task") {
    if (!s(a.goal))
      return { error: "goal is required" };
    return runTask(root, a.goal, typeof a.maxTokens === "number" ? a.maxTokens : undefined) ?? { error: "not ready: call tome_init" };
  }
  if (name === "tome_edit") {
    if (!s(a.ref) || typeof a.body !== "string")
      return { error: "ref and body are required" };
    const ref = resolveRef(root, a.ref), run2 = () => editSymbol(root, ref, a.body, s(a.expect) || undefined);
    return refresh(root, a.verify === true ? withVerify(root, ref.slice(0, ref.lastIndexOf(":")), run2) : run2());
  }
  if (name === "tome_insert") {
    if (!s(a.ref) || typeof a.body !== "string")
      return { error: "ref and body are required" };
    return refresh(root, insertAfter(root, resolveRef(root, a.ref), a.body));
  }
  if (name === "tome_delete") {
    if (!s(a.ref))
      return { error: "ref is required" };
    return refresh(root, deleteSymbol(root, resolveRef(root, a.ref), a.force === true));
  }
  if (!s(a.path) || typeof a.old !== "string" || typeof a.new !== "string")
    return { error: "path, old and new are required" };
  return refresh(root, replaceText(root, a.path, a.old, a.new, a.force === true));
}
var LANE_NAMES, s = (x) => typeof x === "string" ? x : "";
var init_handlers_lane = __esm(() => {
  init_detect();
  init_update();
  init_task();
  init_choices();
  init_edit();
  init_insert();
  init_verify();
  LANE_NAMES = new Set(["tome_task", "tome_edit", "tome_insert", "tome_delete", "tome_replace"]);
});

// src/ops/rename.ts
import { readFileSync as readFileSync16 } from "fs";
import { join as join18 } from "path";
function definedAt(root, name) {
  return (scanRefs(root, name, true) ?? []).flatMap((f) => {
    const syms = extractSymbolsFor(f.path, readFileSync16(join18(root, f.path), "utf8"));
    return syms.filter((s2) => memberName(s2.name) === name).map((s2) => `${f.path}:${s2.start}`);
  });
}
function renameSymbol(root, from, to, apply = false, all = false) {
  const old = memberName(from);
  if (!IDENT2.test(old) || !IDENT2.test(to))
    return fail("names must be identifiers");
  if (old === to)
    return fail("old and new names are the same");
  if (!scanRefs(root, old))
    return fail("not ready: run tome init");
  if (!definedAt(root, old).length)
    return fail(`${old} is not defined in the indexed files; use tome_replace`);
  const clash = definedAt(root, to)[0];
  if (clash)
    return fail(`collision: ${to} already defined at ${clash}`);
  const files = (scanRefs(root, old, all) ?? []).filter((f) => f.count);
  const uses = files.reduce((n, f) => n + f.count, 0);
  const seen = scanRefs(root, old) ?? [], skipped = seen.reduce((n, f) => n + f.skipped, 0), local = seen.reduce((n, f) => n + f.shadowed, 0);
  const where = `${uses} uses in ${files.length} files${skipped && !all ? `; ${skipped} in strings/comments/templates left alone` : ""}${local && !all ? `; ${local} in scopes with their own ${old} left alone` : ""}`;
  if (!apply)
    return { ok: true, text: `dry-run rename ${old}\u2192${to}: ${where} (${files.slice(0, 6).map((f) => f.path).join(", ")}${files.length > 6 ? ", \u2026" : ""}). Repeat with apply=true to write.` };
  const before = new Map;
  try {
    for (const f of files) {
      const text = readFileSync16(join18(root, f.path), "utf8");
      before.set(f.path, text);
      save(join18(root, f.path), rewriteFile(f.path, text, old, to, all));
    }
  } catch (e) {
    for (const [p, t] of before)
      save(join18(root, p), t);
    return fail(`rolled back: ${e?.code ?? "write failed"}; nothing changed`);
  }
  return { ok: true, text: `ok rename ${old}\u2192${to} ${where}` };
}
var init_rename = __esm(() => {
  init_edit();
  init_ack();
  init_lang();
  init_scan_file();
  init_refs();
});

// src/ops/batch.ts
import { readFileSync as readFileSync17, existsSync as existsSync8 } from "fs";
import { join as join19 } from "path";
function touched(root, o) {
  if (o.op === "edit" || o.op === "insert" || o.op === "delete")
    return [s2(o.ref).slice(0, Math.max(0, s2(o.ref).lastIndexOf(":")))];
  if (o.op === "replace")
    return [s2(o.path)];
  return (scanRefs(root, memberName(s2(o.from))) ?? []).map((f) => f.path);
}
function one(root, o) {
  if (o.op === "edit")
    return editSymbol(root, resolveRef(root, s2(o.ref)), s2(o.body), s2(o.expect) || undefined);
  if (o.op === "insert")
    return insertAfter(root, resolveRef(root, s2(o.ref)), s2(o.body));
  if (o.op === "delete")
    return deleteSymbol(root, resolveRef(root, s2(o.ref)));
  if (o.op === "replace")
    return replaceText(root, s2(o.path), s2(o.old), s2(o.new), o.force === true);
  if (o.op === "rename")
    return renameSymbol(root, s2(o.from), s2(o.to), true);
  return fail(`unknown op "${o.op}" (edit | insert | delete | replace | rename)`);
}
function runBatch(root, ops) {
  if (!Array.isArray(ops) || !ops.length)
    return fail("ops must be a non-empty array");
  if (ops.length > MAX_OPS)
    return fail(`at most ${MAX_OPS} ops per batch`);
  const backup = new Map;
  const acks = [];
  for (const [i, o] of ops.entries()) {
    for (const p of touched(root, o))
      if (p && !backup.has(p) && existsSync8(join19(root, p)))
        backup.set(p, readFileSync17(join19(root, p), "utf8"));
    const r = one(root, o ?? {});
    if (!r.ok) {
      for (const [p, t] of backup)
        save(join19(root, p), t);
      return fail(`rolled back: op ${i + 1} (${s2(o?.op)}) failed: ${r.text}; nothing changed`);
    }
    acks.push(r.text);
  }
  return { ok: true, text: acks.join(`
`) };
}
var MAX_OPS = 50, s2 = (x) => typeof x === "string" ? x : "";
var init_batch = __esm(() => {
  init_edit();
  init_ack();
  init_choices();
  init_insert();
  init_rename();
  init_refs();
});

// src/adapters/mcp/handlers-ops.ts
async function handleOpsTool(name, a, root) {
  if (name === "tome_refs") {
    const files = scanRefs(root, s3(a.name), a.all === true);
    return files ? { text: formatRefs(s3(a.name), files) } : { error: "name must be an identifier and the index must exist" };
  }
  if (name === "tome_check") {
    const r2 = runCheck(root, s3(a.script) || "test", typeof a.maxTokens === "number" ? a.maxTokens : undefined);
    return { ok: r2.ok, text: r2.text };
  }
  const r = name === "tome_rename" ? renameSymbol(root, s3(a.from), s3(a.to), a.apply === true, a.all === true) : runBatch(root, a.ops);
  if (name === "tome_rename" && r.ok && a.apply !== true)
    return { ok: true, ack: r.text };
  return refresh(root, r);
}
var OPS_NAMES, s3 = (x) => typeof x === "string" ? x : "";
var init_handlers_ops = __esm(() => {
  init_refs();
  init_rename();
  init_check();
  init_batch();
  init_handlers_lane();
  OPS_NAMES = new Set(["tome_refs", "tome_rename", "tome_check", "tome_batch"]);
});

// src/adapters/mcp/handlers.ts
function runCascade(root, purpose, maxTokens, defPath, definition, fullSkeleton) {
  let campaign;
  try {
    campaign = defPath ? loadCascadeDef(root, defPath, maxTokens) : definition !== undefined ? parseCascadeDef(definition, maxTokens) : defaultCascade(purpose || "understand codebase", maxTokens);
  } catch (e) {
    return { error: e.message };
  }
  if (fullSkeleton !== undefined)
    campaign.fullSkeleton = fullSkeleton;
  const r = runCampaign(root, campaign);
  if (!r || !r.phases.length)
    return { error: "not ready" };
  return {
    usedTokens: r.usedTokens,
    focus: r.position.focus,
    context: r.context,
    fullSkeleton: !!campaign.fullSkeleton,
    phases: r.phases.map((p) => ({ id: p.id, kept: p.mat.receipt.kept, tok: p.mat.usedTokens, silent: p.silent }))
  };
}
async function handleTool(name, args, root) {
  const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  switch (name) {
    case "tome_detect":
      return { ...detect(root), git: gitDelta(root) };
    case "tome_init": {
      const snap = await init({ root, force: !!a.force, human: !!a.human });
      return { ok: true, hash: snap.hash, files: snap.stats.files, symbols: snap.stats.symbols };
    }
    case "tome_update": {
      const r = await update({ root, human: !!a.human });
      return { ok: true, mode: r.mode, hash: r.snap.hash, changed: r.changed.slice(0, 30) };
    }
    case "tome_position":
      return { position: positionString(root) };
    case "tome_focus": {
      const mat = materialize(root, { query: str5(a.query), paths: strs2(a.paths), maxTokens: a.maxTokens });
      if (!mat)
        return { error: "not ready" };
      return { position: mat.position, usedTokens: mat.usedTokens, context: mat.context };
    }
    case "tome_slice": {
      if (typeof a.ref !== "string" || !a.ref)
        return { error: "ref is required" };
      const r = sliceSymbol(root, resolveRef(root, a.ref), a.maxTokens);
      return r.ok ? r : { error: r.text };
    }
    case "tome_cascade":
      return runCascade(root, a.purpose, a.maxTokens, str5(a.def), a.definition, typeof a.fullSkeleton === "boolean" ? a.fullSkeleton : undefined);
    case "tome_diff": {
      const r = materializeDiff(root, { base: str5(a.base), maxTokens: a.maxTokens });
      return "error" in r ? { error: r.error } : { base: r.base, usedTokens: r.usedTokens, context: r.context, files: r.files.map((f) => ({ path: f.path, status: f.status, touched: f.touched.map((t) => t.name) })), impact: r.impact, tests: r.tests };
    }
    case "tome_git_delta":
      return gitDelta(root);
    default:
      if (LANE_NAMES.has(name))
        return handleLaneTool(name, a, root);
      return OPS_NAMES.has(name) ? handleOpsTool(name, a, root) : { error: `unknown tool ${name}` };
  }
}
var str5 = (x) => typeof x === "string" ? x : undefined, strs2 = (x) => Array.isArray(x) ? x.filter((v) => typeof v === "string") : undefined;
var init_handlers = __esm(() => {
  init_detect();
  init_init();
  init_update();
  init_focus();
  init_slice();
  init_plan();
  init_def();
  init_run();
  init_git();
  init_diff();
  init_choices();
  init_handlers_lane();
  init_handlers_ops();
});

// src/adapters/mcp/server.ts
var exports_server = {};
__export(exports_server, {
  runMcp: () => runMcp,
  handleRpc: () => handleRpc
});
async function handleRpc(req, root) {
  if (typeof req !== "object" || req === null || Array.isArray(req)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!validId(req.id) || req.method !== undefined && typeof req.method !== "string") {
    return { jsonrpc: "2.0", id: validId(req.id) ? req.id : null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!req.method)
    return null;
  const ok = (result) => ({ jsonrpc: "2.0", id: req.id, result });
  const err = (code, message) => ({ jsonrpc: "2.0", id: req.id, error: { code, message } });
  switch (req.method) {
    case "initialize":
      return ok({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "tome", version: VERSION }
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      try {
        const result = await handleTool(req.params?.name, req.params?.arguments, root);
        logCall(root, String(req.params?.name), req.params?.arguments, result);
        return ok({
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          ...result?.error ? { isError: true } : {}
        });
      } catch (e) {
        return err(-32000, e?.message || String(e));
      }
    default:
      if (req.method.startsWith("notifications/") || req.id === undefined)
        return null;
      return err(-32601, "Method not found");
  }
}
async function runMcp(root = process.cwd()) {
  process.env.TOME_SESSION ??= `mcp${process.pid}`;
  const { stdin, stdout } = process;
  stdin.setEncoding("utf8");
  let buf = "";
  const inflight = new Set;
  const send = (msg) => stdout.write(JSON.stringify(msg) + `
`);
  const handleLine = async (line) => {
    if (!line.trim())
      return;
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    let res;
    try {
      res = await handleRpc(req, root);
    } catch (e) {
      res = { jsonrpc: "2.0", id: validId(req?.id) ? req.id : null, error: { code: -32603, message: e?.message || "Internal error" } };
    }
    if (res)
      send(res);
  };
  const dispatch = (line) => {
    const p = handleLine(line).finally(() => inflight.delete(p));
    inflight.add(p);
  };
  stdin.on("data", (chunk) => {
    buf += chunk;
    const lines2 = buf.split(`
`);
    buf = lines2.pop() || "";
    for (const line of lines2)
      dispatch(line);
  });
  await new Promise((resolve4) => stdin.on("end", resolve4));
  if (buf.trim())
    dispatch(buf);
  await Promise.allSettled([...inflight]);
}
var validId = (id) => id === undefined || id === null || typeof id === "string" || typeof id === "number";
var init_server = __esm(() => {
  init_log();
  init_definitions();
  init_handlers();
});

// src/cli/commands.ts
var exports_commands = {};
__export(exports_commands, {
  requireReady: () => requireReady,
  cmdWatch: () => cmdWatch,
  cmdUpdate: () => cmdUpdate,
  cmdStatus: () => cmdStatus,
  cmdPosition: () => cmdPosition,
  cmdMcp: () => cmdMcp,
  cmdInit: () => cmdInit
});
function requireReady(root) {
  if (!detect(root).ready) {
    console.error("Run `tome init`");
    process.exit(1);
  }
}
async function cmdStatus(root) {
  const d = detect(root);
  console.log(JSON.stringify({ ...d, git: gitDelta(root) }, null, 2));
  process.exit(d.ready ? 0 : 1);
}
async function cmdInit(root, a) {
  const snap = await init({ root, force: a.has("--force"), human: a.has("--human") });
  if (a.has("--agents")) {
    const { writeGuides: writeGuides2 } = await Promise.resolve().then(() => (init_write(), exports_write));
    for (const g of writeGuides2(root))
      console.error(`${g.file}: ${g.action}`);
  }
  console.log(JSON.stringify({
    ok: true,
    hash: snap.hash,
    files: snap.stats.files,
    symbols: snap.stats.symbols,
    bytes: snap.stats.bytes
  }, null, 2));
}
async function cmdUpdate(root, a) {
  const { snap, changed, mode } = await update({
    root,
    force: a.has("--force"),
    human: a.has("--human")
  });
  console.log(JSON.stringify({
    ok: true,
    mode,
    hash: snap.hash,
    files: snap.stats.files,
    symbols: snap.stats.symbols,
    changed: changed.slice(0, 20)
  }, null, 2));
}
function cmdPosition(root) {
  requireReady(root);
  console.log(positionString(root));
}
async function cmdWatch(root, a) {
  const { watch: watch2 } = await Promise.resolve().then(() => (init_watch(), exports_watch));
  const w2 = watch2({ root, human: a.has("--human") });
  process.on("SIGINT", () => {
    w2.close();
    process.exit(0);
  });
  await new Promise(() => {});
}
async function cmdMcp(root) {
  const { runMcp: runMcp2 } = await Promise.resolve().then(() => (init_server(), exports_server));
  await runMcp2(root);
}
var init_commands = __esm(() => {
  init_detect();
  init_init();
  init_update();
  init_focus();
  init_git();
});

// src/campaign/report.ts
function formatCampaignReceipt(r) {
  const lines2 = [
    `campaign ${r.id} purpose=${r.purpose.slice(0, 60)}`,
    `used=${r.usedTokens} phases=${r.phases.length}`
  ];
  for (const p of r.phases) {
    lines2.push(`  ${p.id} [${p.silent ? "silent" : "open"}] kept=${p.mat.receipt.kept.length} tok=${p.mat.usedTokens}`);
  }
  return lines2.join(`
`);
}

// src/cli/context-commands.ts
var exports_context_commands = {};
__export(exports_context_commands, {
  cmdSlice: () => cmdSlice,
  cmdFocus: () => cmdFocus,
  cmdDiff: () => cmdDiff,
  cmdCascade: () => cmdCascade
});
async function cmdFocus(root, a) {
  requireReady(root);
  const query = a.positional.join(" ") || undefined;
  const mat = materialize(root, { query, maxTokens: a.num("--budget", DEFAULT_BUDGET) });
  if (!mat) {
    console.error("Failed");
    process.exit(1);
  }
  if (a.has("--json")) {
    console.log(JSON.stringify({
      position: mat.position,
      usedTokens: mat.usedTokens,
      context: mat.context,
      receipt: mat.receipt
    }, null, 2));
    return;
  }
  console.log(mat.context);
  console.error(`
# used ${mat.usedTokens} tokens | focus: ${mat.position.focus.join(", ")}`);
  if (a.has("--receipt"))
    console.error(`
` + formatReceipt(mat.receipt));
}
async function cmdCascade(root, a) {
  requireReady(root);
  const purpose = a.positional.join(" ") || "understand codebase";
  const planFile = a.value("--plan");
  let campaign;
  try {
    campaign = planFile ? loadCascadeDef(root, planFile, a.num("--budget", 900)) : defaultCascade(purpose, a.num("--budget", 900));
  } catch (e) {
    console.error(`tome: ${e.message}`);
    process.exit(1);
  }
  const r = runCampaign(root, campaign);
  if (!r) {
    console.error("cascade failed");
    process.exit(1);
  }
  if (a.has("--json")) {
    console.log(JSON.stringify({
      id: r.id,
      purpose: r.purpose,
      usedTokens: r.usedTokens,
      focus: r.position.focus,
      context: r.context,
      phases: r.phases.map((p) => ({ id: p.id, goal: p.goal, kept: p.mat.receipt.kept, tok: p.mat.usedTokens }))
    }, null, 2));
    return;
  }
  console.log(r.context);
  console.error(`
` + formatCampaignReceipt(r));
  console.error(`# focus: ${r.position.focus.join(", ")}`);
}
async function cmdSlice(root, a) {
  const ref = a.positional[0];
  if (!ref) {
    console.error("usage: tome slice path[:symbol] [--budget N]");
    process.exit(1);
  }
  const r = sliceSymbol(root, ref, a.num("--budget", 400));
  if (!r.ok) {
    console.error(r.text);
    process.exit(1);
  }
  console.log(r.text);
  console.error(`
# used ${r.used} tokens${r.hash ? ` | h:${r.hash}` : ""}`);
}
async function cmdDiff(root, a) {
  const r = materializeDiff(root, { base: a.positional[0], maxTokens: a.value("--budget") === undefined ? undefined : a.num("--budget", 1200) });
  if ("error" in r) {
    console.error(`tome: ${r.error}`);
    process.exit(1);
  }
  if (a.has("--json")) {
    console.log(JSON.stringify(r, null, 2));
    return;
  }
  console.log(r.context);
  console.error(`
# used ${r.usedTokens} tokens | ${r.files.length} changed file(s)`);
}
var init_context_commands = __esm(() => {
  init_focus();
  init_slice();
  init_plan();
  init_def();
  init_run();
  init_diff();
  init_commands();
});

// src/cli/agents-command.ts
var exports_agents_command = {};
__export(exports_agents_command, {
  cmdAgents: () => cmdAgents
});
function cmdAgents(root, a) {
  const only = a.value("--only");
  const results = writeGuides(root, {
    agents: only !== "llms",
    llms: only !== "agents",
    check: a.has("--check"),
    print: a.has("--print")
  });
  for (const r of results) {
    if (r.text !== undefined)
      console.log(`--- ${r.file} (${r.action}) ---
${r.text}`);
    else
      console.log(`${r.file}: ${a.has("--check") && r.action !== "unchanged" ? "out of date (" + r.action + ")" : r.action}`);
    if (r.warning)
      console.error(`warning: ${r.file}: ${r.warning}`);
  }
  if (a.has("--check") && results.some((r) => r.action !== "unchanged" && r.action !== "skipped"))
    process.exit(1);
}
var init_agents_command = __esm(() => {
  init_write();
});

// src/cli/lane-commands.ts
var exports_lane_commands = {};
__export(exports_lane_commands, {
  cmdTask: () => cmdTask,
  cmdReplace: () => cmdReplace,
  cmdInsert: () => cmdInsert,
  cmdEdit: () => cmdEdit,
  cmdDelete: () => cmdDelete
});
import { readFileSync as readFileSync18 } from "fs";
async function cmdTask(root, a) {
  requireReady(root);
  const goal = a.positional.join(" ");
  if (!goal) {
    console.error('usage: tome task "<goal>" [--budget N]');
    process.exit(1);
  }
  const r = runTask(root, goal, a.value("--budget") === undefined ? undefined : a.num("--budget", 900));
  if (!r) {
    console.error("tome: task failed");
    process.exit(1);
  }
  console.log(a.has("--json") ? JSON.stringify(r, null, 2) : formatTask(r));
}
async function finish(root, r, tool) {
  logCall(root, tool, {}, r.text);
  if (!r.ok) {
    console.error(`tome: ${r.text}`);
    process.exit(1);
  }
  if (detect(root).ready)
    await update({ root });
  console.log(r.text);
}
async function cmdEdit(root, a) {
  const ref = a.positional[0];
  if (!ref) {
    console.error("usage: tome edit path:symbol [--expect h:xxxx] < new-body");
    process.exit(1);
  }
  const full = resolveRef(root, ref), body2 = readFileSync18(0, "utf8");
  const run2 = () => editSymbol(root, full, body2, a.value("--expect"));
  await finish(root, a.has("--verify") ? withVerify(root, full.slice(0, full.lastIndexOf(":")), run2) : run2(), "tome_edit");
}
async function cmdReplace(root, a) {
  const path2 = a.positional[0], old = a.value("--old"), repl = a.value("--new");
  if (!path2 || old === undefined || repl === undefined) {
    console.error("usage: tome replace path --old TEXT --new TEXT");
    process.exit(1);
  }
  await finish(root, replaceText(root, path2, old, repl, a.has("--force")), "tome_replace");
}
async function cmdInsert(root, a) {
  if (!a.positional[0]) {
    console.error("usage: tome insert <ref> < new-code   (adds a symbol after <ref>)");
    process.exit(1);
  }
  await finish(root, insertAfter(root, resolveRef(root, a.positional[0]), readFileSync18(0, "utf8")), "tome_insert");
}
async function cmdDelete(root, a) {
  if (!a.positional[0]) {
    console.error("usage: tome delete <ref> [--force]");
    process.exit(1);
  }
  await finish(root, deleteSymbol(root, resolveRef(root, a.positional[0]), a.has("--force")), "tome_delete");
}
var init_lane_commands = __esm(() => {
  init_task();
  init_choices();
  init_edit();
  init_insert();
  init_verify();
  init_log();
  init_detect();
  init_update();
  init_commands();
});

// src/cli/ops-commands.ts
var exports_ops_commands = {};
__export(exports_ops_commands, {
  cmdRename: () => cmdRename,
  cmdRefs: () => cmdRefs,
  cmdCheck: () => cmdCheck,
  cmdBatch: () => cmdBatch
});
import { readFileSync as readFileSync19 } from "fs";
function cmdRefs(root, a) {
  requireReady(root);
  const name = a.positional[0] ?? "";
  const files = scanRefs(root, name, a.has("--all"));
  if (!files) {
    console.error("usage: tome refs <identifier>");
    process.exit(1);
  }
  console.log(formatRefs(name, files));
}
async function done(root, r, wrote, tool) {
  logCall(root, tool, {}, r.text);
  if (!r.ok) {
    console.error(`tome: ${r.text}`);
    process.exit(1);
  }
  if (wrote && detect(root).ready)
    await update({ root });
  console.log(r.text);
}
async function cmdRename(root, a) {
  requireReady(root);
  const [from, to] = a.positional;
  if (!from || !to) {
    console.error("usage: tome rename <from> <to> [--apply]");
    process.exit(1);
  }
  const apply = a.has("--apply");
  await done(root, renameSymbol(root, from, to, apply, a.has("--all")), apply, "tome_rename");
}
async function cmdCheck(root, a) {
  const r = runCheck(root, a.positional[0] ?? "test", a.value("--budget") === undefined ? undefined : a.num("--budget", 300));
  console.log(r.text);
  process.exit(r.ok ? 0 : 1);
}
async function cmdBatch(root) {
  let ops;
  try {
    ops = JSON.parse(readFileSync19(0, "utf8"));
  } catch {
    console.error("tome: stdin must be a JSON array of ops");
    process.exit(1);
  }
  await done(root, runBatch(root, ops), true, "tome_batch");
}
var init_ops_commands = __esm(() => {
  init_refs();
  init_rename();
  init_check();
  init_batch();
  init_log();
  init_detect();
  init_update();
  init_commands();
});

// src/hooks/pretool.ts
import { existsSync as existsSync9, readFileSync as readFileSync20 } from "fs";
import { isAbsolute as isAbsolute5, join as join20, relative as relative5 } from "path";
function decide(p, env = process.env) {
  if (env.TOME_HOOKS === "off")
    return ALLOW;
  const file2 = p.tool_input?.file_path;
  if (!file2 || p.tool_name !== "Write" && p.tool_name !== "Read")
    return ALLOW;
  const abs = isAbsolute5(file2) ? file2 : join20(p.cwd ?? process.cwd(), file2);
  if (!existsSync9(abs))
    return ALLOW;
  let tokens;
  try {
    tokens = estimateTokens(readFileSync20(abs, "utf8"));
  } catch {
    return ALLOW;
  }
  const shown = p.cwd ? relative5(p.cwd, abs) || file2 : file2;
  if (p.tool_name === "Write" && tokens > num(env.TOME_HOOK_WRITE_TOKENS, 600))
    return { block: true, message: `tome: ${shown} is ~${tokens} tokens; a whole-file Write costs them all. Use \`tome edit ${shown}:<symbol>\` (only the new body) or \`tome replace ${shown} --old X --new Y\`.` };
  const ranged = p.tool_input?.offset !== undefined || p.tool_input?.limit !== undefined;
  if (p.tool_name === "Read" && !ranged && tokens > num(env.TOME_HOOK_READ_TOKENS, 3000))
    return { block: true, message: `tome: ${shown} is ~${tokens} tokens. Use \`tome slice ${shown}:<symbol>\` or \`tome focus "<task>"\`, or Read again with offset and limit.` };
  return ALLOW;
}
function runPretool(stdin) {
  try {
    const p = JSON.parse(stdin);
    const d = decide(p);
    if (d.block) {
      logCall(p.cwd ?? process.cwd(), `hook_block_${p.tool_name}`, {}, d.message);
      console.error(d.message);
      return 2;
    }
  } catch {}
  return 0;
}
var ALLOW, num = (v, d) => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d;
var init_pretool = __esm(() => {
  init_log();
  ALLOW = { block: false, message: "" };
});

// src/guard/calls.ts
function errSignature(out) {
  const lines2 = out.split(`
`).map((l) => l.trim()).filter(Boolean);
  const line = [...lines2].reverse().find((l) => /error|exception|not found|no such|failed|denied|cannot|unable|traceback/i.test(l)) ?? lines2.at(-1) ?? "";
  return line.replace(/(\/[\w.@+-]+)+/g, "<p>").replace(/0x[0-9a-f]+|\b\d+\b/gi, "#").replace(/\s+/g, " ").slice(0, 120);
}
function toCall(p) {
  const tool = String(p?.tool_name ?? "");
  if (!tool)
    return null;
  const inp = p.tool_input ?? {};
  const out = text(p.tool_response) + " " + text(p.error);
  const failedEvent = /failure/i.test(String(p.hook_event_name ?? "")) || !!p.error;
  const ok = !failedEvent && p.tool_response?.is_error !== true && !FAIL_OUT.test(out);
  const cmd = typeof inp.command === "string" ? inp.command.replace(/\s+/g, " ").trim().slice(0, 200) : undefined;
  const file2 = typeof inp.file_path === "string" ? inp.file_path : undefined;
  const body2 = cmd ?? (file2 ? `${file2}#${hash(text(inp.new_string ?? inp.content ?? inp.offset ?? ""))}` : hash(text(inp)));
  return { tool, sig: `${tool}:${body2}`, ok, err: ok ? "" : errSignature(out), file: file2, cmd };
}
var hash = (s4) => {
  let h = 5381;
  for (let i = 0;i < s4.length; i++)
    h = (h << 5) + h + s4.charCodeAt(i) | 0;
  return (h >>> 0).toString(36);
}, text = (v) => typeof v === "string" ? v : v == null ? "" : typeof v === "object" ? Object.values(v).map(text).join(`
`) : String(v), FAIL_OUT;
var init_calls = __esm(() => {
  FAIL_OUT = /(^|\n)\s*(exit code:?\s*[1-9]\d*|command not found|traceback \(most recent)/i;
});

// src/guard/loop.ts
function detect2(calls, fired) {
  const w2 = calls.slice(-WINDOW), last = w2.at(-1);
  if (!last || (fired._since ?? Infinity) < COOLDOWN)
    return null;
  const rules12 = [];
  if (!last.ok) {
    rules12.push({
      key: `same-fail:${last.sig}`,
      seen: count(w2, (c) => !c.ok && c.sig === last.sig && c.err === last.err),
      need: 3,
      message: `tome: \`${(last.cmd ?? last.file ?? last.tool).slice(0, 80)}\` has now failed repeatedly (${last.err || "no message"}). Re-running it will not change the result: read the error, check the environment or inputs, then try a different command.`
    });
    rules12.push({
      key: `same-err:${last.err}`,
      seen: last.err ? count(w2.slice(-12), (c) => !c.ok && c.err === last.err) : 0,
      need: 4,
      message: `tome: the same error keeps coming back across different attempts (${last.err}). The cause is probably not in the thing you keep changing; step back and look at what that error names.`
    });
  }
  if (last.ok && last.tool !== "Read")
    rules12.push({
      key: `same-call:${last.sig}`,
      seen: count(w2.slice(-8), (c) => c.sig === last.sig),
      need: 5,
      message: `tome: the identical call has run ${count(w2.slice(-8), (c) => c.sig === last.sig)} times in a row with no change. Do something different or report what blocks you.`
    });
  if (last.file && /Edit|Write/.test(last.tool)) {
    const recent = w2.slice(-15), edits = count(recent, (c) => c.file === last.file && /Edit|Write/.test(c.tool));
    rules12.push({
      key: `churn:${last.file}`,
      seen: recent.some((c) => !c.ok && count(recent, (d) => !d.ok && d.err === c.err) >= 2) ? edits : 0,
      need: 5,
      message: `tome: ${last.file.split("/").pop()} has been edited ${edits} times while the same failure stands. Stop patching: re-run the failing check once, read its first error only, and decide whether to revert and take another route.`
    });
  }
  for (const r of rules12) {
    if (r.seen >= r.need + REPEAT_AFTER * (fired[r.key] ?? 0))
      return { key: r.key, message: r.message };
  }
  return null;
}
var WINDOW = 30, COOLDOWN = 4, REPEAT_AFTER = 4, count = (xs, f) => xs.filter(f).length;

// src/guard/facts.ts
function invocation(cmd) {
  const seg = cmd.split(/&&|\|\||;|\|/).map((s4) => s4.trim()).filter((s4) => s4 && !/^(cd|export|source|set)\b/.test(s4))[0];
  if (!seg)
    return null;
  const toks = seg.split(" ").filter((t) => !/^[A-Z_]+=/.test(t));
  const at5 = toks.findIndex((t, i) => i < 5 && !WRAP.has(t) && !t.startsWith("-"));
  return at5 < 0 ? null : { intent: toks[at5].replace(/^.*\//, ""), prefix: toks.slice(0, at5 + 1).join(" ") };
}
function learn(calls, facts, session2, now = Date.now()) {
  const bash = calls.map((c, i) => ({ c, i })).filter((x) => x.c.tool === "Bash" && x.c.cmd);
  let changed = false;
  for (const f of bash.filter((x) => !x.c.ok)) {
    const fi = invocation(f.c.cmd);
    if (!fi)
      continue;
    const s4 = bash.find((x) => x.i > f.i && x.i <= f.i + LOOKAHEAD && x.c.ok && invocation(x.c.cmd)?.intent === fi.intent && invocation(x.c.cmd).prefix !== fi.prefix);
    if (!s4)
      continue;
    const good = invocation(s4.c.cmd).prefix, key = `${fi.prefix} \u2192 ${good}`;
    const e = facts[key] ??= { bad: fi.prefix, good, sessions: [], last: now };
    if (!e.sessions.includes(session2)) {
      e.sessions.push(session2);
      changed = true;
    }
    e.last = now;
  }
  const keys = Object.keys(facts).sort((a, b) => facts[b].last - facts[a].last);
  for (const k of keys.slice(MAX_FACTS)) {
    delete facts[k];
    changed = true;
  }
  return changed;
}
function render2(facts) {
  return Object.values(facts).filter((f) => f.sessions.length >= NEED_SESSIONS).map((f) => `use \`${f.good}\`, not \`${f.bad}\` (failed here, worked in ${f.sessions.length} sessions)`).join(`
`);
}
var WRAP, MAX_FACTS = 12, NEED_SESSIONS = 2, LOOKAHEAD = 8;
var init_facts = __esm(() => {
  WRAP = new Set(["python", "python3", "py", "npx", "bunx", "bun", "node", "uv", "poetry", "run", "exec", "-m", "sh", "bash", "pipx", "pnpm", "yarn", "npm", "x", "dlx", "env"]);
});

// src/guard/usage.ts
function sanitize2(v) {
  if (!v || !Array.isArray(v.sessions) || typeof v.tools !== "object" || !v.tools)
    return emptyUsage();
  const tools = {};
  for (const [k, ss] of Object.entries(v.tools))
    if (Array.isArray(ss))
      tools[k] = ss.filter((x) => typeof x === "string");
  return { sessions: v.sessions.filter((x) => typeof x === "string"), tools };
}
function note(u, session2, tool) {
  let changed = false;
  if (!u.sessions.includes(session2)) {
    u.sessions = [...u.sessions, session2].slice(-KEEP);
    changed = true;
  }
  if (tool) {
    const ss = u.tools[tool] ??= [];
    if (!ss.includes(session2)) {
      ss.push(session2);
      u.tools[tool] = ss.slice(-KEEP);
      changed = true;
    }
  }
  return changed;
}
function proposals(u, extra = [], min = MIN_SESSIONS) {
  if (u.sessions.length < min)
    return [];
  const recent = new Set(u.sessions.slice(-min));
  const cands = new Set([...OPTIONAL, ...Object.keys(u.tools).filter((t) => t.startsWith("mcp__")), ...extra]);
  const out = [];
  for (const t of [...cands].sort()) {
    if (NEVER_PRUNE.has(t) || (u.tools[t] ?? []).some((s4) => recent.has(s4)))
      continue;
    const before = (u.tools[t] ?? []).length;
    out.push({ tool: t, reason: before ? `used in ${before} older session${before > 1 ? "s" : ""}, none of the last ${min}` : `never used in ${u.sessions.length} sessions` });
  }
  return out;
}
var KEEP = 60, MIN_SESSIONS = 6, NEVER_PRUNE, OPTIONAL, emptyUsage = () => ({ sessions: [], tools: {} });
var init_usage = __esm(() => {
  NEVER_PRUNE = new Set(["Bash", "BashOutput", "KillShell", "Read", "Edit", "Write", "MultiEdit", "Grep", "Glob", "LS", "TodoWrite", "Task", "ExitPlanMode", "SlashCommand"]);
  OPTIONAL = ["NotebookEdit", "NotebookRead", "WebFetch", "WebSearch"];
});

// src/guard/hook.ts
import { existsSync as existsSync10, mkdirSync as mkdirSync2, readFileSync as readFileSync21, readdirSync as readdirSync4, statSync as statSync8, unlinkSync as unlinkSync2 } from "fs";
import { join as join21 } from "path";
function sweep(d) {
  try {
    for (const n of readdirSync4(d))
      if (n !== "facts.json" && n.endsWith(".json") && Date.now() - statSync8(join21(d, n)).mtimeMs > STALE_MS)
        unlinkSync2(join21(d, n));
  } catch {}
}
function runPosttool(stdin, env = process.env) {
  if (env.TOME_GUARD === "off")
    return 0;
  try {
    const p = JSON.parse(stdin), call = toCall(p), root = p.cwd ?? process.cwd();
    if (!call)
      return 0;
    const d = dir(root), id = safeId(p.session_id);
    let nudge = "";
    mkdirSync2(d, { recursive: true });
    withLock(join21(d, ".lock"), () => {
      const uf = join21(d, "usage.json"), u = loadUsage(root);
      if (note(u, id, call.tool))
        writeAtomic(uf, JSON.stringify(u));
      const file2 = join21(d, `${id}.json`), s4 = readJson(file2, { calls: [], fired: {} });
      s4.calls = [...s4.calls, call].slice(-KEEP2);
      s4.fired._since = (s4.fired._since ?? Infinity) + 1;
      const n = detect2(s4.calls, s4.fired);
      if (n) {
        s4.fired[n.key] = (s4.fired[n.key] ?? 0) + 1;
        s4.fired._since = 0;
        nudge = n.message;
      }
      writeAtomic(file2, JSON.stringify(s4));
      const ff = join21(d, "facts.json"), facts = readJson(ff, {});
      if (learn(s4.calls, facts, id))
        writeAtomic(ff, JSON.stringify(facts));
      sweep(d);
    });
    if (nudge) {
      logCall(root, "guard_nudge", {}, nudge);
      console.error(nudge);
      return 2;
    }
  } catch {}
  return 0;
}
function runSession(stdin) {
  try {
    const p = JSON.parse(stdin || "{}"), root = p.cwd ?? process.cwd();
    if (p.session_id) {
      mkdirSync2(dir(root), { recursive: true });
      withLock(join21(dir(root), ".lock"), () => {
        const u = loadUsage(root);
        if (note(u, safeId(p.session_id)))
          writeAtomic(join21(dir(root), "usage.json"), JSON.stringify(u));
      });
    }
    const facts = existsSync10(dir(root)) ? render2(loadFacts(root)) : "";
    if (facts)
      console.log(`tome facts for this repo:
${facts}`);
  } catch {}
  return 0;
}
var KEEP2 = 40, STALE_MS, dir = (root) => join21(getTomeDir(root), "guard"), readJson = (f, d) => {
  try {
    return JSON.parse(readFileSync21(f, "utf8"));
  } catch {
    return d;
  }
}, safeId = (s4) => String(s4 ?? "anon").replace(/[^\w-]/g, "_").slice(0, 64), loadUsage = (root) => sanitize2(readJson(join21(dir(root), "usage.json"), null)), loadFacts = (root) => readJson(join21(dir(root), "facts.json"), {});
var init_hook = __esm(() => {
  init_paths();
  init_fsutil();
  init_log();
  init_calls();
  init_facts();
  init_usage();
  STALE_MS = 3 * 86400000;
});

// src/hooks/install.ts
import { existsSync as existsSync11, readFileSync as readFileSync22 } from "fs";
import { dirname as dirname2, join as join22, resolve as resolve4 } from "path";
import { fileURLToPath } from "url";
function readSettings(file2) {
  if (!existsSync11(file2))
    return {};
  const j = JSON.parse(readFileSync22(file2, "utf8"));
  if (!j || typeof j !== "object" || Array.isArray(j))
    throw new Error("settings file is not a JSON object; not touched");
  return j;
}
function mergeHooks(settings, add) {
  const hooks = { ...settings.hooks ?? {} };
  for (const ev of new Set(EVENTS.map((e) => e[0]))) {
    const kept = (Array.isArray(hooks[ev]) ? hooks[ev] : []).filter((e) => !ours(e));
    const mine = add ? EVENTS.filter((e) => e[0] === ev).map(([, matcher, sub]) => ({ ...matcher ? { matcher } : {}, hooks: [{ type: "command", command: hookCommand(sub) }] })) : [];
    const next = [...kept, ...mine];
    if (next.length)
      hooks[ev] = next;
    else
      delete hooks[ev];
  }
  const out = { ...settings, hooks };
  if (!Object.keys(hooks).length)
    delete out.hooks;
  return out;
}
function installHooks(file2, add) {
  const merged = mergeHooks(readSettings(file2), add);
  writeAtomic(file2, JSON.stringify(merged, null, 2) + `
`);
  return `${add ? "installed" : "removed"} tome hooks in ${file2}`;
}
var EVENTS, SELF, HERE, MAIN, hookCommand = (sub = "pretool") => `${process.execPath} ${JSON.stringify(MAIN)} hook ${sub}`, settingsPath = (root, scope = "local") => scope === "user" ? join22(process.env.HOME ?? root, ".claude", "settings.json") : join22(root, ".claude", scope === "shared" ? "settings.json" : "settings.local.json"), ours = (e) => Array.isArray(e?.hooks) && e.hooks.some((h) => /\bhook (pretool|posttool|session)\b/.test(String(h?.command)));
var init_install = __esm(() => {
  init_fsutil();
  EVENTS = [
    ["PreToolUse", "Write|Read", "pretool"],
    ["PostToolUse", "*", "posttool"],
    ["PostToolUseFailure", "*", "posttool"],
    ["SessionStart", undefined, "session"]
  ];
  SELF = fileURLToPath(import.meta.url);
  HERE = dirname2(SELF);
  MAIN = /\.ts$/.test(SELF) ? resolve4(HERE, "../cli/main.ts") : existsSync11(join22(HERE, "cli.js")) ? join22(HERE, "cli.js") : SELF;
});

// src/profile/table.ts
var PROFILES, claudeCodeSettings = (p) => ({
  effortLevel: p.effort,
  maxEffortLevel: p.effort,
  env: { MAX_THINKING_TOKENS: String(p.thinkingTokens), CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(p.maxOutputTokens) }
}), apiParams = (p) => ({ max_tokens: p.maxOutputTokens, ...p.thinkingTokens >= 1024 ? { thinking: { type: "enabled", budget_tokens: p.thinkingTokens } } : {} });
var init_table = __esm(() => {
  PROFILES = {
    low: { effort: "low", thinkingTokens: 0, maxOutputTokens: 4000, tiers: { lookup: "small", edit: "small", rename: "small", test: "small", debug: "small", review: "small" } },
    mid: { effort: "medium", thinkingTokens: 4000, maxOutputTokens: 8000, tiers: { lookup: "small", edit: "small", rename: "small", test: "small", debug: "mid", review: "mid" } },
    high: { effort: "high", thinkingTokens: 16000, maxOutputTokens: 16000, tiers: { lookup: "small", edit: "mid", rename: "small", test: "mid", debug: "large", review: "large" } }
  };
});

// src/profile/apply.ts
function profileText(name) {
  const p = PROFILES[name];
  if (!p)
    return null;
  return JSON.stringify({ profile: name, claudeCodeSettings: claudeCodeSettings(p), apiParams: apiParams(p), modelTierPerLane: p.tiers }, null, 2);
}
function writeProfile(root, name, scope = "local") {
  const p = PROFILES[name];
  if (!p)
    return null;
  const file2 = settingsPath(root, scope), s4 = readSettings(file2), c = claudeCodeSettings(p);
  writeAtomic(file2, JSON.stringify({ ...s4, effortLevel: c.effortLevel, maxEffortLevel: c.maxEffortLevel, env: { ...s4.env ?? {}, ...c.env } }, null, 2) + `
`);
  return `profile ${name}: wrote effortLevel, maxEffortLevel, ${Object.keys(c.env).join(", ")} to ${file2}`;
}
var init_apply = __esm(() => {
  init_table();
  init_install();
  init_fsutil();
});

// src/stats/report.ts
function group(calls, key) {
  const m = new Map;
  for (const c of calls) {
    const k = key(c);
    if (!k)
      continue;
    const r = m.get(k) ?? { key: k, calls: 0, inTok: 0, outTok: 0 };
    r.calls++;
    r.inTok += c.inTok;
    r.outTok += c.outTok;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.outTok - a.outTok);
}
function formatStats(calls) {
  if (!calls.length)
    return "no calls logged yet (MCP calls and CLI edit/replace/rename/batch are recorded)";
  const line = (r) => `${r.key.padEnd(14)} ${String(r.calls).padStart(5)} calls  in ${String(r.inTok).padStart(7)}  out ${String(r.outTok).padStart(7)}`;
  const lanes = byLane(calls);
  return ["tool           (tokens are estimates of what tome received / delivered)", ...byTool(calls).map(line), ...lanes.length ? ["", "lane", ...lanes.map(line)] : []].join(`
`);
}
var byTool = (calls) => group(calls, (c) => c.tool), byLane = (calls) => group(calls, (c) => c.lane);

// src/cli/guard-commands.ts
var exports_guard_commands = {};
__export(exports_guard_commands, {
  cmdStats: () => cmdStats,
  cmdProfile: () => cmdProfile,
  cmdHooks: () => cmdHooks,
  cmdHook: () => cmdHook
});
import { readFileSync as readFileSync23, rmSync as rmSync3 } from "fs";
function cmdHook(_root, a) {
  const run2 = { pretool: runPretool, posttool: runPosttool, session: runSession }[a.positional[0] ?? ""];
  if (!run2) {
    console.error("usage: tome hook pretool|posttool|session  (reads the host's JSON on stdin)");
    process.exit(1);
  }
  let input = "";
  try {
    input = readFileSync23(0, "utf8");
  } catch {}
  process.exit(run2(input));
}
function cmdHooks(root, a) {
  const sub = a.positional[0];
  const file2 = settingsPath(root, scopeOf(a));
  if (sub === "print")
    return console.log(hookCommand());
  if (sub !== "install" && sub !== "uninstall") {
    console.error("usage: tome hooks install|uninstall|print [--shared|--user]");
    process.exit(1);
  }
  try {
    console.log(installHooks(file2, sub === "install"));
  } catch (e) {
    console.error(`tome: ${e.message}`);
    process.exit(1);
  }
}
function cmdProfile(root, a) {
  const name = a.positional[0] ?? "";
  const out = a.has("--write") ? writeProfile(root, name, scopeOf(a)) : profileText(name);
  if (!out) {
    console.error(`usage: tome profile ${Object.keys(PROFILES).join("|")} [--write] [--shared|--user]`);
    process.exit(1);
  }
  console.log(out);
}
function cmdStats(root, a) {
  if (a.has("--goals")) {
    const goals = exportGoals(root);
    return console.log(a.has("--json") ? JSON.stringify(goals, null, 2) : goals.join(`
`));
  }
  if (a.has("--reset")) {
    rmSync3(statsFile(root), { force: true });
    return console.log("stats cleared");
  }
  const calls = readCalls(root);
  console.log(a.has("--json") ? JSON.stringify({ tools: byTool(calls), lanes: byLane(calls) }, null, 2) : formatStats(calls));
}
var scopeOf = (a) => a.has("--user") ? "user" : a.has("--shared") ? "shared" : "local";
var init_guard_commands = __esm(() => {
  init_pretool();
  init_hook();
  init_install();
  init_apply();
  init_table();
  init_log();
  init_history();
});

// src/guard/prune.ts
function applyDeny(settings, tools) {
  const have = new Set(denyOf(settings));
  const added = tools.filter((t) => !have.has(t));
  if (!added.length)
    return { settings, added };
  return { settings: { ...settings, permissions: { ...settings.permissions ?? {}, deny: [...denyOf(settings), ...added] } }, added };
}
function restoreDeny(settings, tools) {
  if (!tools.length || !settings.permissions)
    return settings;
  const deny = denyOf(settings).filter((t) => !tools.includes(t));
  const permissions = { ...settings.permissions, deny };
  if (!deny.length)
    delete permissions.deny;
  const out = { ...settings, permissions };
  if (!Object.keys(permissions).length)
    delete out.permissions;
  return out;
}
var denyOf = (s4) => Array.isArray(s4?.permissions?.deny) ? s4.permissions.deny.filter((x) => typeof x === "string") : [];

// src/cli/prune-command.ts
var exports_prune_command = {};
__export(exports_prune_command, {
  cmdPrune: () => cmdPrune
});
import { join as join23 } from "path";
import { readFileSync as readFileSync24 } from "fs";
function cmdPrune(root, a) {
  const sub = a.positional[0] ?? "report";
  const file2 = settingsPath(root, scopeOf2(a));
  try {
    if (sub === "restore") {
      let tools = [];
      try {
        tools = JSON.parse(readFileSync24(record(root), "utf8")).tools ?? [];
      } catch {}
      if (!tools.length)
        return say("tome: nothing to restore (prune apply has not run here)");
      writeAtomic(file2, JSON.stringify(restoreDeny(readSettings(file2), tools), null, 2) + `
`);
      writeAtomic(record(root), JSON.stringify({ tools: [] }));
      return say(`restored ${tools.length} tool${tools.length > 1 ? "s" : ""} in ${file2}: ${tools.join(", ")}`);
    }
    if (sub !== "report" && sub !== "apply") {
      console.error("usage: tome prune [report|apply|restore] [--min N] [--catalog A,B] [--shared|--user]");
      process.exit(1);
    }
    const usage = loadUsage(root), min = a.num("--min", 6);
    const extra = (a.value("--catalog") ?? "").split(",").map((s4) => s4.trim()).filter(Boolean);
    const props = proposals(usage, extra, min);
    if (!usage.sessions.length)
      return say("tome: no tool usage recorded yet. Run `tome hooks install`; usage builds up session by session.");
    if (usage.sessions.length < min)
      return say(`tome: ${usage.sessions.length} of ${min} sessions recorded; too early to say which tools are idle.`);
    if (!props.length)
      return say(`tome: no idle tools after ${usage.sessions.length} sessions.`);
    if (sub === "report")
      return say([`idle tools (each costs its definition in every session):`, ...props.map((p) => `  ${p.tool}  ${p.reason}`), "`tome prune apply` denies them; `tome prune restore` undoes it."].join(`
`));
    const { settings, added } = applyDeny(readSettings(file2), props.map((p) => p.tool));
    if (!added.length)
      return say("tome: every idle tool is already denied.");
    writeAtomic(file2, JSON.stringify(settings, null, 2) + `
`);
    writeAtomic(record(root), JSON.stringify({ tools: added }));
    say(`denied ${added.length} idle tool${added.length > 1 ? "s" : ""} in ${file2}: ${added.join(", ")}`);
  } catch (e) {
    console.error(`tome: ${e.message}`);
    process.exit(1);
  }
}
var scopeOf2 = (a) => a.has("--user") ? "user" : a.has("--shared") ? "shared" : "local", record = (root) => join23(getTomeDir(root), "guard", "pruned.json"), say = (m) => console.log(m);
var init_prune_command = __esm(() => {
  init_paths();
  init_fsutil();
  init_install();
  init_hook();
  init_usage();
});

// src/cli/args.ts
var VALUE_FLAGS = ["--budget", "--only", "--expect", "--old", "--new", "--write-to", "--min", "--catalog", "--plan"];
function parseArgs(argv, valueFlags = VALUE_FLAGS) {
  const [cmd = "status", ...rest] = argv;
  const positional = [];
  const flags = new Set;
  const values = new Map;
  for (let i = 0;i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("-")) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = eq < 0 ? a : a.slice(0, eq);
    if (!valueFlags.includes(name)) {
      flags.add(name);
      continue;
    }
    if (eq >= 0)
      values.set(name, a.slice(eq + 1));
    else if (i + 1 < rest.length)
      values.set(name, rest[++i]);
  }
  return {
    cmd,
    positional,
    has: (f) => flags.has(f) || values.has(f),
    value: (f) => values.get(f),
    num: (f, fallback) => {
      const n = parseInt(values.get(f) ?? "", 10);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    }
  };
}

// src/cli/help.ts
var TOPICS = {
  explore: [
    'tome focus "<task>" --budget 800   ranked files and signatures (--receipt shows why)',
    'tome cascade "<goal>" --budget 1200   survey \u2192 select \u2192 isolate in one budget',
    "tome cascade --plan plan.json   custom phases (id, goal, budget, query, paths, expose, silent, bodies; fullSkeleton)",
    "tome diff [branch]   changed symbols, importers, tests to run",
    "tome position   ultra-compact cursor; tome update [--force] refresh the index after outside changes"
  ].join(`
`),
  edit: [
    "tome edit <ref> [--expect h:x] [--verify]   replace one symbol body (stdin); --verify runs typecheck and rolls back if the edit breaks it",
    "tome insert <ref> < body   add a new symbol after <ref>;  tome delete <ref> [--force]   refused while the symbol is still used",
    "tome replace <path> --old X --new Y   X must occur once",
    "tome refs <name>   uses (code only; --all adds strings/comments);  tome rename <from> <to> [--apply] [--all]",
    "tome batch   JSON ops on stdin: [{op:edit|insert|delete|replace|rename,\u2026}], all-or-nothing"
  ].join(`
`),
  check: "tome check [test|typecheck|check|lint|build] [--budget N]   package.json script, Makefile target, or cargo/go/pytest; PASS or a short FAIL digest with the symbols involved",
  hooks: `tome hooks install|uninstall|print [--shared|--user]   block whole-file Write/Read of big files, nudge failure loops, state learned repo facts at session start (Claude Code; default: .claude/settings.local.json)
TOME_HOOKS=off, TOME_GUARD=off, TOME_HOOK_WRITE_TOKENS (600), TOME_HOOK_READ_TOKENS (3000)`,
  prune: "tome prune [report|apply|restore] [--min N] [--catalog A,B] [--shared|--user]   tools unused in the last N sessions (default 6) that cost a definition every session; apply denies them in settings, restore undoes exactly that. Core tools are never proposed. Needs `tome hooks install` to count usage.",
  profile: `tome profile low|mid|high [--write] [--shared|--user]   effort level, effort cap, output cap; prints the model tier per lane
tome stats [--json] [--reset] [--goals]   tokens tome delivered (estimates); --goals exports real task goals`
};
function helpText(topic) {
  if (topic && TOPICS[topic])
    return TOPICS[topic];
  return `topics: ${Object.keys(TOPICS).join(" | ")}   (tome help <topic>)`;
}

// src/cli/main.ts
var HELP = `tome ${VERSION} \u2014 minimal LLM codebase position
Commands: status | init | update | position
  focus [q] [--budget N] [--json] [--receipt]
  cascade [purpose] [--budget N] [--json]
  diff [ref] [--budget N] [--json]   changed symbols + bodies + importers + tests (working tree vs HEAD, or vs merge-base of ref)
  task "<goal>" [--budget N] [--json]   lane + context + exact next calls (start here)
  insert <ref> < code | delete <ref> [--force] | help <topic>   add / remove a symbol; rarely used commands
  edit path:symbol [--expect h:xxxx] [--verify] < body   replace one symbol body (stdin); replace path --old X --new Y   unique-string replace
  refs <name> | rename <from> <to> [--apply] | check [test|typecheck|check|lint|build] | batch (JSON ops on stdin)
  hooks install|uninstall|print [--user]   block whole-file Write/Read in Claude Code (merge-safe)
  prune [report|apply|restore] [--min N]   idle tools (unused for N sessions) \u2192 permissions.deny, reversible
  profile low|mid|high [--write] [--user]   thinking/output caps + model tier per lane
  stats [--json] [--reset]   tokens tome delivered, per tool and lane
  slice path[:symbol] [--budget N] | watch | mcp
Flags: --force (init, update)  --human (init, update, watch)  --agents (init)
  agents [--check] [--print] [--only agents|llms]   create/refresh AGENTS.md + llms.txt (only the managed block changes)`;
var HANDLERS = {
  status: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdStatus,
  detect: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdStatus,
  init: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdInit,
  update: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdUpdate,
  position: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdPosition,
  focus: async () => (await Promise.resolve().then(() => (init_context_commands(), exports_context_commands))).cmdFocus,
  ctx: async () => (await Promise.resolve().then(() => (init_context_commands(), exports_context_commands))).cmdFocus,
  cascade: async () => (await Promise.resolve().then(() => (init_context_commands(), exports_context_commands))).cmdCascade,
  agents: async () => (await Promise.resolve().then(() => (init_agents_command(), exports_agents_command))).cmdAgents,
  diff: async () => (await Promise.resolve().then(() => (init_context_commands(), exports_context_commands))).cmdDiff,
  slice: async () => (await Promise.resolve().then(() => (init_context_commands(), exports_context_commands))).cmdSlice,
  task: async () => (await Promise.resolve().then(() => (init_lane_commands(), exports_lane_commands))).cmdTask,
  edit: async () => (await Promise.resolve().then(() => (init_lane_commands(), exports_lane_commands))).cmdEdit,
  replace: async () => (await Promise.resolve().then(() => (init_lane_commands(), exports_lane_commands))).cmdReplace,
  insert: async () => (await Promise.resolve().then(() => (init_lane_commands(), exports_lane_commands))).cmdInsert,
  delete: async () => (await Promise.resolve().then(() => (init_lane_commands(), exports_lane_commands))).cmdDelete,
  help: async () => (_r, a) => console.log(helpText(a.positional[0])),
  refs: async () => (await Promise.resolve().then(() => (init_ops_commands(), exports_ops_commands))).cmdRefs,
  rename: async () => (await Promise.resolve().then(() => (init_ops_commands(), exports_ops_commands))).cmdRename,
  check: async () => (await Promise.resolve().then(() => (init_ops_commands(), exports_ops_commands))).cmdCheck,
  batch: async () => (await Promise.resolve().then(() => (init_ops_commands(), exports_ops_commands))).cmdBatch,
  hook: async () => (await Promise.resolve().then(() => (init_guard_commands(), exports_guard_commands))).cmdHook,
  hooks: async () => (await Promise.resolve().then(() => (init_guard_commands(), exports_guard_commands))).cmdHooks,
  profile: async () => (await Promise.resolve().then(() => (init_guard_commands(), exports_guard_commands))).cmdProfile,
  prune: async () => (await Promise.resolve().then(() => (init_prune_command(), exports_prune_command))).cmdPrune,
  stats: async () => (await Promise.resolve().then(() => (init_guard_commands(), exports_guard_commands))).cmdStats,
  watch: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdWatch,
  mcp: async () => (await Promise.resolve().then(() => (init_commands(), exports_commands))).cmdMcp
};
async function run2(argv, root = process.cwd()) {
  const args = parseArgs(argv);
  if (["help", "--help", "-h"].includes(args.cmd))
    return console.log(HELP);
  if (["version", "--version", "-v"].includes(args.cmd))
    return console.log(VERSION);
  const load2 = HANDLERS[args.cmd];
  if (!load2) {
    console.error(`Unknown: ${args.cmd}. Run tome help`);
    process.exit(1);
  }
  const handler = await load2();
  await handler(root, args);
}
if (import.meta.main) {
  run2(process.argv.slice(2)).catch((e) => {
    console.error(`tome: ${e?.message ?? e}`);
    if (process.env.TOME_DEBUG)
      console.error(e?.stack);
    process.exit(1);
  });
}
export {
  run2 as run
};
