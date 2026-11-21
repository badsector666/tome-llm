import { describe, test, expect } from "bun:test";
import { extractSymbols, extractImports } from "../src/extract/symbols.ts";
import { maskSource } from "../src/extract/mask.ts";
import { extractCallNames } from "../src/extract/edges.ts";
import { denseSkeleton } from "../src/extract/skeleton.ts";

const SRC = `import { foo } from "./bar.ts";
export const MAX = 5;
export function outer(a: number) {
  const inner = (x: number) => {
    return x; // } stray brace in a comment
  };
  return inner(a) + "}";
}
export type Pair = {
  a: number;
};
export type Kind = "x" | "y";
`;

describe("symbols", () => {
  const syms = extractSymbols("d.ts", SRC);
  const byName = Object.fromEntries(syms.map((s) => [s.name, s]));

  test("finds functions, arrows, types and exported consts", () => {
    expect(Object.keys(byName).sort()).toEqual(["Kind", "MAX", "Pair", "inner", "outer"]);
    expect(byName.MAX.kind).toBe("const");
  });

  test("computes real end lines, ignoring braces in strings and comments", () => {
    expect([byName.MAX.start, byName.MAX.end]).toEqual([2, 2]);
    expect([byName.outer.start, byName.outer.end]).toEqual([3, 8]);
    expect([byName.inner.start, byName.inner.end]).toEqual([4, 6]);
    expect([byName.Pair.start, byName.Pair.end]).toEqual([9, 11]);
    expect([byName.Kind.start, byName.Kind.end]).toEqual([12, 12]);
  });
});

const MULTI = `export async function pack<T>(
  root: string,
  opts: { a: number; b: (x: number) => void },
): Promise<void> {
  return;
}
export const run = async (
  a: number,
  b: string,
): Promise<void> => {
  console.log(a, b);
};
const total = (price * qty);
export const inc = (n: number) => n + 1;
`;

describe("multi-line declarations", () => {
  const syms = extractSymbols("m.ts", MULTI);
  const byName = Object.fromEntries(syms.map((s) => [s.name, s]));

  test("indexes generics and parameter lists that span lines", () => {
    expect(Object.keys(byName).sort()).toEqual(["inc", "pack", "run"]);
    expect(byName.pack.sig).toBe("function pack(root: string, opts: { a: number; b: (x: number) => void })");
    expect(byName.run.sig).toBe("const run = (a: number, b: string) =>");
  });

  test("ends at the function body, not at braces inside the parameters", () => {
    expect([byName.pack.start, byName.pack.end]).toEqual([1, 6]);
    expect([byName.run.start, byName.run.end]).toEqual([7, 12]);
    expect([byName.inc.start, byName.inc.end]).toEqual([14, 14]);
  });

  test("a parenthesized expression is not an arrow function", () => {
    expect(byName.total).toBeUndefined();
  });
});

describe("imports and calls", () => {
  test("imports and call names", () => {
    expect(extractImports(SRC)).toContain("./bar.ts");
    expect(extractCallNames("const v = foo(1) + bar(2); if (x) {}")).toEqual(["foo", "bar"]);
  });
});

describe("skeleton", () => {
  test("dense form lists imports first, then symbols", () => {
    const out = denseSkeleton("d.ts", SRC).split("\n");
    expect(out[0]).toBe("i:./bar.ts");
    expect(out).toContain("const MAX");
    expect(out).toContain("function outer(a: number)");
    expect(out).toContain("type Pair"); // no more "type type Pair"
    expect(out.some((l) => l.startsWith("const const") || l.startsWith("type type"))).toBe(false);
  });
  test("empty files give an empty string", () => {
    expect(denseSkeleton("e.ts", "// nothing here\n")).toBe("");
  });
});

const CLASS_SRC = `export class Auth {
  constructor(private key: string) {}
  async login(user: string, pass: string): Promise<boolean> {
    return true;
  }
  static fromEnv(): Auth {
    return new Auth(process.env.KEY!);
  }
  get token(): string { return this.key; }
}
`;

describe("class methods", () => {
  const syms = extractSymbols("auth.ts", CLASS_SRC);
  const by = Object.fromEntries(syms.map((s) => [s.name, s]));

  test("members are qualified by their class", () => {
    expect(Object.keys(by).sort()).toEqual(["Auth", "Auth.constructor", "Auth.fromEnv", "Auth.login", "Auth.token"]);
  });

  test("methods get kind 'method' and useful signatures", () => {
    expect(by.Auth.kind).toBe("class");
    expect(by["Auth.login"].kind).toBe("method");
    expect(by["Auth.login"].sig).toBe("method login(user: string, pass: string)");
    expect(by["Auth.constructor"].sig).toContain("constructor");
  });

  test("a method's range is its own body", () => {
    expect([by["Auth.login"].start, by["Auth.login"].end]).toEqual([3, 5]);
    expect([by.Auth.start, by.Auth.end]).toEqual([1, 10]);
  });
});

describe("scope awareness", () => {
  test("call statements are never indexed, and never clobber real declarations", () => {
    const src = `export function main() {
  setup();
  run(1);
}
function setup() {
  // real body
}
function run(n: number) {
  return n;
}
describe("x", () => {
  test("y", () => {
    expect(run(2)).toBe(2);
  });
});
setup();
`;
    const syms = extractSymbols("m.ts", src);
    expect(syms.map((s) => s.name).sort()).toEqual(["main", "run", "setup"]);
    const setup = syms.find((s) => s.name === "setup")!;
    expect([setup.start, setup.end]).toEqual([5, 7]);
  });

  test("same method name in two classes stays distinct", () => {
    const src = "class A {\n  run() {\n    return 1;\n  }\n}\nclass B {\n  run() {\n    return 2;\n  }\n}\n";
    const names = extractSymbols("ab.ts", src).map((s) => s.name);
    expect(names).toContain("A.run");
    expect(names).toContain("B.run");
  });

  test("private, static, async, accessor and field-arrow members", () => {
    const src = `class K extends Base {
  #secret(a) {
    return a;
  }
  static async make(): Promise<K> {
    return new K();
  }
  get size() {
    return 1;
  }
  handle = async (e: Event) => {
    return e;
  };
}
`;
    const names = extractSymbols("k.ts", src).map((s) => s.name).sort();
    expect(names).toEqual(["K", "K.#secret", "K.handle", "K.make", "K.size"]);
  });

  test("anonymous class expressions do not create a symbol named 'extends'", () => {
    const src = "module.exports = class extends Base {\n  run() {\n    return 1;\n  }\n};\n";
    const names = extractSymbols("c.js", src).map((s) => s.name);
    expect(names).not.toContain("extends");
    expect(names).toContain("(class).run");
  });

  test("object literals and nested blocks inside a class do not produce members", () => {
    const src = "class P {\n  go() {\n    const o = { a() { return 1; } };\n    if (o) {\n      other(1);\n    }\n  }\n}\n";
    expect(extractSymbols("p.ts", src).map((s) => s.name).sort()).toEqual(["P", "P.go"]);
  });
});

describe("real-world TypeScript shapes", () => {
  test("braces inside a class header's type arguments are not the class body", () => {
    const src = `export class Request extends EventEmitter<{
  redirect: Request;
  error: string;
}> {
  constructor(a: number) {
    super();
  }
  get disposed(): boolean {
    return true;
  }
  @decorated
  async fetch(): Promise<void> {
    return;
  }
}
class Plain<T = {}> implements I, J {
  go() {
    return 1;
  }
}
class Mixed extends mixin({ a: 1 }, Base) {
  run() {
    return 2;
  }
}
`;
    const names = extractSymbols("r.ts", src).map((s) => s.name).sort();
    expect(names).toEqual(["Mixed", "Mixed.run", "Plain", "Plain.go", "Request", "Request.constructor", "Request.disposed", "Request.fetch"]);
  });

  test("export var / let / const are all exported values", () => {
    const names = extractSymbols("v.ts", "export var A = 1;\nexport let B;\nexport const C = 2;\nvar hidden = 3;\n").map((s) => s.name);
    expect(names).toEqual(["A", "B", "C"]);
  });

  test("a getter and its setter are both indexed", () => {
    const src = "class P {\n  get size() {\n    return 1;\n  }\n  set size(v) {\n    this.v = v;\n  }\n}\n";
    expect(extractSymbols("p.ts", src).map((s) => s.name)).toEqual(["P", "P.size", "P.set_size"]);
  });
});

describe("object literals and exports assignments", () => {
  test("object-literal methods, accessors and arrow properties are indexed", () => {
    const src = `export const api = {
  fetch(x: number) {
    return x;
  },
  get value() {
    return 1;
  },
  set value(v: number) {
    this.v = v;
  },
  load: (n: number) => n,
  bare: n => n,
};
`;
    expect(extractSymbols("api.ts", src).map((s) => s.name)).toEqual(["api", "api.fetch", "api.value", "api.set_value", "api.load", "api.bare"]);
  });

  test("anonymous object literals get a stable (object) owner", () => {
    const src = `export default {
  run() {}
};
module.exports = {
  stop() {}
};
`;
    expect(extractSymbols("o.js", src).map((s) => s.name)).toEqual(["(object).run", "(object).stop"]);
  });

  test("exports.x = function / arrow / bare arrow / class are indexed", () => {
    const src = `exports.helper = function (a: number) {
  return a;
};
exports.arrow = (b: number) => b;
exports.bare = c => c;
exports.Widget = class {
  run() {}
};
`;
    const syms = extractSymbols("x.js", src);
    expect(syms.map((s) => s.name)).toEqual(["helper", "arrow", "bare", "Widget", "Widget.run"]);
    expect(syms[0].kind).toBe("fn");
    expect(syms[3].kind).toBe("class");
  });

  test("getter and setter keep distinct stable keys", () => {
    const src = "class P {\n  get size() { return 1; }\n  set size(v) {}\n}\n";
    expect(extractSymbols("p.ts", src).map((s) => s.name)).toEqual(["P", "P.size", "P.set_size"]);
  });
});

describe("declaration shapes and ranges", () => {
  test("bare-parameter arrows, function expressions and generics", () => {
    const src = `const double = x => x * 2
const inc = async n => n + 1
var legacy = function (a, b) {
  return a + b;
};
export function pick<T extends object>(o: T, key: string): unknown {
  return o;
}
`;
    const by = Object.fromEntries(extractSymbols("s.js", src).map((s) => [s.name, s]));
    expect(Object.keys(by).sort()).toEqual(["double", "inc", "legacy", "pick"]);
    expect(by.double.sig).toBe("const double = (x) =>");
  });

  test("semicolon-less one-liners end on their own line (they do not swallow the next function)", () => {
    const src = "const isFlag = w => w.startsWith('-')\nconst other = (a) => a\nfunction later() {\n  return 1;\n}\n";
    const by = Object.fromEntries(extractSymbols("n.js", src).map((s) => [s.name, s]));
    expect([by.isFlag.start, by.isFlag.end]).toEqual([1, 1]);
    expect([by.other.start, by.other.end]).toEqual([2, 2]);
    expect([by.later.start, by.later.end]).toEqual([3, 5]);
  });

  test("a class longer than 120 lines keeps its real end line", () => {
    const body = Array.from({ length: 150 }, (_, i) => `  m${i}() {\n    return ${i};\n  }`).join("\n");
    const src = `export class Big {\n${body}\n}\n`;
    const big = extractSymbols("big.ts", src).find((s) => s.name === "Big")!;
    expect(big.end).toBe(2 + 150 * 3);
  });

  test("Allman braces, multi-line unions and multi-line chains", () => {
    const src = `function a()
{
  return 1;
}
type K =
  | "x"
  | "y"
const chained = foo
  .bar()
  .baz()
function z() {}
`;
    const by = Object.fromEntries(extractSymbols("a.ts", src).map((s) => [s.name, s]));
    expect([by.a.start, by.a.end]).toEqual([1, 4]);
    expect([by.K.start, by.K.end]).toEqual([5, 7]);
    expect(by.z.start).toBe(11);
  });

  test("enums and interfaces", () => {
    const src = "export enum Color {\n  Red,\n}\nexport interface Shape {\n  area(): number;\n}\n";
    expect(extractSymbols("e.ts", src).map((s) => s.name)).toEqual(["Color", "Shape"]);
  });
});

describe("masking", () => {
  test("comments, strings and templates become spaces; columns are preserved", () => {
    const src = 'const a = "x}"; // tail {\n/* block {\n still */ const b = `t${1}\nu}`;\nok();';
    const out = maskSource(src);
    expect(out.length).toBe(5);
    out.forEach((l, i) => expect(l.length).toBe(src.split("\n")[i].length));
    expect(out.join("").includes("}")).toBe(false);
    expect(out[4]).toBe("ok();");
  });
});

describe("imports", () => {
  test("all static import/export-from shapes", () => {
    const src = `import "./side.ts";
import a from "./a.ts";
import { b, c as d } from './b.ts';
import * as e from "./e.ts";
import type { T } from "./t.ts";
import f, { g } from "./f.ts";
export { h } from "./h.ts";
export * from "./i.ts";
export * as j from "./j.ts";
import {
  k,
  l,
} from "./kl.ts";
`;
    expect(extractImports(src).sort()).toEqual(["./a.ts", "./b.ts", "./e.ts", "./f.ts", "./h.ts", "./i.ts", "./j.ts", "./kl.ts", "./side.ts", "./t.ts"]);
  });

  test("strings and exports that only look like imports are not edges", () => {
    const src = 'export const x = "from \'./nope.ts\'";\nexport default "./also-nope.ts";\nexport type A = "b";\nconst s = "import x from \'./inside-string.ts\'";\n';
    expect(extractImports(src)).not.toContain("./nope.ts");
    expect(extractImports(src)).not.toContain("./also-nope.ts");
  });

  test("a huge file of words and braces is linear (no regex backtracking blow-up)", () => {
    const src = Array.from({ length: 30000 }, (_, i) => `export class C${i} {`).join("\n");
    const t = performance.now();
    extractImports(src);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  test("require() and dynamic import() count as edges", () => {
    const src = "const a = require('./a.js');\nconst b = await import('./b.ts');\nimport c from './c.ts';\nexport * from './d.ts';";
    expect(extractImports(src).sort()).toEqual(["./a.js", "./b.ts", "./c.ts", "./d.ts"]);
  });
});
