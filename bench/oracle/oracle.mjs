/** Independent ground truth: enumerate declarations with the TypeScript compiler AST (not Tome's regexes). */
import { createRequire } from "module";
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

/** TypeScript is a dev-time tool for this harness only (Tome itself stays zero-dep): project-local first, then global. */
function loadTypeScript() {
  const from = (dir) => { const t = createRequire(path.join(dir, "noop.js"))("typescript"); if (!t.ScriptTarget) throw new Error("typescript has no JS compiler API"); return t; }; // TypeScript 7+ (native) does not ship it: use 5.x
  try { return from(process.cwd()); } catch {}
  try { return from(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim()); } catch {}
  throw new Error("bench/oracle needs the TypeScript compiler API: run `npm i -g typescript@5` (dev-time only; version 7+ has no JS API).");
}
const ts = loadTypeScript();

const IGNORE = new Set(["node_modules", ".git", ".tome", "dist", "build", "coverage", ".next", ".nuxt", ".cache", "vendor", "__pycache__", ".venv", "target", "bin", "obj"]);
const EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"]);

export function listSourceFiles(root, maxDepth = 12) {
  const out = [];
  (function rec(dir, depth) {
    if (depth > maxDepth) return;
    for (const name of fs.readdirSync(dir)) {
      if (IGNORE.has(name) || name.startsWith(".")) continue;
      const abs = path.join(dir, name);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) rec(abs, depth + 1);
      else if (st.isFile() && EXT.has(path.extname(name).toLowerCase())) out.push(path.relative(root, abs).replace(/\\/g, "/"));
    }
  })(root, 0);
  return out.sort();
}

const hasExport = (n) => (ts.getCombinedModifierFlags?.(n) & ts.ModifierFlags.Export) !== 0 || n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

function memberName(m) {
  if (ts.isConstructorDeclaration(m)) return "constructor";
  const n = m.name;
  if (!n) return null;
  if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n) || ts.isStringLiteral(n)) return n.text;
  return null;
}

/** Module-level declarations + class members. Nested helpers inside functions are not "API surface". */
const PY_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "py-oracle.py");

/** Python ground truth for many files in ONE python3 process: [[absPath, relName], ...] → Map(rel → declarations | names). */
export function pythonDeclarations(pairs, { names = false } = {}) {
  if (!pairs.length) return new Map();
  const out = execFileSync("python3", [PY_SCRIPT, ...(names ? ["--names"] : [])], { input: JSON.stringify(pairs), encoding: "utf8", maxBuffer: 1 << 29 });
  return new Map(Object.entries(JSON.parse(out)));
}

/** Module-level declarations + class members of ONE source text (the unit the extractor works on). */
export function declarationsOfSource(rel, text) {
  const decls = [];
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
  const line = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const push = (kind, name, node, owner) => name && decls.push({ path: rel, name, kind, owner, start: line(node.getStart(sf)), end: line(node.getEnd()) });
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st)) { if (st.name && st.body) push("fn", st.name.text, st); }
    else if (ts.isClassDeclaration(st)) {
      if (st.name) push("class", st.name.text, st);
      for (const m of st.members) {
        if (ts.isMethodDeclaration(m) || ts.isGetAccessorDeclaration(m) || ts.isSetAccessorDeclaration(m) || ts.isConstructorDeclaration(m)) {
          if (m.body) push("method", memberName(m), m, st.name?.text);
        }
      }
    } else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) push("type", st.name.text, st);
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        const init = d.initializer;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) push("fn", d.name.text, st);
        else if (hasExport(st)) push("const", d.name.text, st);
      }
    }
  }
  return decls;
}

export function declarations(root) {
  const decls = [];
  const files = listSourceFiles(root);
  for (const rel of files.filter((f) => !f.endsWith(".py"))) decls.push(...declarationsOfSource(rel, fs.readFileSync(path.join(root, rel), "utf8")));
  const py = pythonDeclarations(files.filter((f) => f.endsWith(".py")).map((f) => [path.join(root, f), f]));
  for (const [rel, ds] of py) decls.push(...ds.map((d) => ({ path: rel, ...d })));
  return decls;
}

/** Every declaration name at ANY depth, per file: lets us tell legitimate nested helpers from bogus index entries. */
export function allDeclNames(root) {
  const names = new Set();
  const pyFiles = listSourceFiles(root).filter((f) => f.endsWith(".py"));
  for (const [rel, list] of pythonDeclarations(pyFiles.map((f) => [path.join(root, f), f]), { names: true })) for (const n of list) names.add(`${rel}:${n}`);
  for (const rel of listSourceFiles(root).filter((f) => !f.endsWith(".py"))) {
    const sf = ts.createSourceFile(rel, fs.readFileSync(path.join(root, rel), "utf8"), ts.ScriptTarget.Latest, true);
    const add = (n) => n && names.add(`${rel}:${n}`);
    (function walk(node) {
      if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) add(node.name?.text);
      else if (ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isConstructorDeclaration(node)) add(memberName(node));
      else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) add(node.name.text);
      else if (ts.isPropertyDeclaration(node) && node.name && (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))) add(node.name.text);
      ts.forEachChild(node, walk);
    })(sf);
  }
  return names;
}

if (process.argv[1]?.endsWith("oracle.mjs") && process.argv[2]) {
  // usage: node bench/oracle/oracle.mjs <dir>   — print how many declarations the oracle sees
  const d = declarations(process.argv[2]);
  const byKind = {};
  for (const x of d) byKind[x.kind] = (byKind[x.kind] || 0) + 1;
  console.log(process.argv[2], "files:", listSourceFiles(process.argv[2]).length, "decls:", d.length, byKind);
}
