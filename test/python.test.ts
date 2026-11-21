import { describe, test, expect } from "bun:test";
import { extractPySymbols } from "../src/extract/py-symbols.ts";
import { extractPyImports, resolvePyImport } from "../src/extract/py-imports.ts";
import { maskPython } from "../src/extract/py-mask.ts";
import { init } from "../src/snapshot/init.ts";
import { materialize } from "../src/core/focus.ts";
import { sliceSymbol } from "../src/core/slice.ts";
import { renderAgents, projectInfo } from "../src/agents/render.ts";
import { withProject } from "./helpers.ts";

const by = (src: string) => Object.fromEntries(extractPySymbols("m.py", src).map((s) => [s.name, s]));
const range = (s: { start: number; end: number }) => [s.start, s.end];

describe("python symbols", () => {
  test("defs, async defs, classes, qualified methods, nested classes; nested functions are not API surface", () => {
    const src = `"""Module doc with def fake(): pass"""
async def top(a: int, b: str = "x:y") -> Dict[str, int]:
    """doc
    def inner_fake(): pass
    """
    def nested():
        return 1
    return a  # trailing comment

class Outer(Base, metaclass=Meta):
    x = 1
    def method(self, k):
        return k

    class Inner:
        def deep(self): pass

def local_class_host():
    class Hidden:
        def m(self): pass
`;
    const s = by(src);
    expect(Object.keys(s)).toEqual(["top", "Outer", "Outer.method", "Outer.Inner", "Outer.Inner.deep", "local_class_host"]);
    expect(s.top.sig).toBe('async def top(a: int, b: str = "x:y") -> Dict[str, int]');
    expect(range(s.top)).toEqual([2, 8]);
    expect(range(s.Outer)).toEqual([10, 16]);
    expect(s["Outer.method"].kind).toBe("method");
    expect(range(s["Outer.Inner.deep"])).toEqual([16, 16]);
  });

  test("end lines ignore trailing comments and blank lines, and honour continuation lines", () => {
    const src = "def a():\n    x = (1,\n  2)\n    return x\n    # trailing comment\n\n\ndef b(): return 1\ndef c(\n    p,\n):\n    pass\n";
    const s = by(src);
    expect(range(s.a)).toEqual([1, 4]);
    expect(range(s.b)).toEqual([8, 8]);
    expect(range(s.c)).toEqual([9, 12]);
    expect(s.c.sig).toBe("def c(p)");
  });

  test("module-level conditional defs count; decorators, redefinition and property setters follow runtime rules", () => {
    const src = `if TYPE_CHECKING:
    def cond(): pass
try:
    def guarded(): pass
except Exception:
    pass

@overload
def f(a: int): ...
def f(a):
    return a

class P:
    @property
    def size(self): return 1
    @size.setter
    def size(self, v): self._v = v
`;
    const s = by(src);
    expect(Object.keys(s)).toEqual(["cond", "guarded", "f", "P", "P.size"]);
    expect(s.f.start).toBe(10); // the later definition wins
    expect(s["P.size"].start).toBe(15); // the getter wins over its setter
  });

  test("constants: UPPER_CASE at module level, multi-line values, chained targets; not inside functions or classes", () => {
    const src = 'MAX_SIZE = {\n    "a": 1,\n}\n_A = B = 3\nlower = 1\ndef f():\n    INNER = 1\nclass C:\n    CLASS_CONST = 1\n';
    const s = by(src);
    expect(Object.keys(s)).toEqual(["MAX_SIZE", "B", "f", "C"]);
    expect(range(s.MAX_SIZE)).toEqual([1, 3]);
  });

  test("tabs, CRLF and PEP 695 generics", () => {
    const tabs = "class T:\n\tdef m(self):\n\t\treturn 1\n\tdef n(self):\n\t\treturn 2\n";
    expect(Object.keys(by(tabs))).toEqual(["T", "T.m", "T.n"]);
    expect(range(by(tabs)["T.m"])).toEqual([2, 3]);
    expect(range(by("def a():\r\n    return 1\r\n\r\ndef b():\r\n    pass\r\n").a)).toEqual([1, 2]);
    expect(Object.keys(by("def first[T](x: T) -> T:\n    return x\nclass Box[T]:\n    pass\n"))).toEqual(["first", "Box"]);
  });

  test("a backslash at the end of a quoted string continues the string (regression: it used to leak bracket depth)", () => {
    const src = 'def a():\n    raise ValueError("must be \\\n    positive, %s" % (k,))\n    return 1\n\ndef b():\n    pass\n';
    const s = by(src);
    expect(range(s.a)).toEqual([1, 4]);
    expect(s.b.start).toBe(6);
  });

  test("hostile input never throws and keeps ranges valid: unterminated strings and brackets, mixed indentation, junk", () => {
    const cases = ['def a():\n    s = """never closed\n    def b(): pass\n', "x = (1,\n\ndef recovered():\n    pass\n", 'def a(:\n  pass\n', "\tdef a():\n        pass\n", "\u0000\u0001 def x(", ""];
    for (const src of cases) {
      const lines = src.split("\n").length;
      for (const sym of extractPySymbols("m.py", src)) expect(sym.start >= 1 && sym.end >= sym.start && sym.end <= lines).toBe(true);
    }
    expect(Object.keys(by("x = (1,\n\ndef recovered():\n    pass\n"))).toContain("recovered"); // an unbalanced bracket does not swallow the rest of the file
  });

  test("linear on large inputs (20k defs; 50k lines of an unclosed bracket)", () => {
    const t = performance.now();
    extractPySymbols("m.py", Array.from({ length: 20000 }, (_, i) => `def f${i}(a):\n    return a`).join("\n"));
    extractPySymbols("m.py", "x = (\n" + "1,\n".repeat(50000));
    expect(performance.now() - t).toBeLessThan(5000);
  });

  test("the mask keeps columns, blanks strings/comments and tracks continuation", () => {
    const m = maskPython('a = "x(" # c(\nb = """\nd(\n"""\nc = 1\n');
    expect(m.masked[0].length).toBe(m.raw[0].length);
    expect(m.masked[0]).not.toContain("(");
    expect(m.logical).toEqual([true, true, false, false, true, true]);
  });
});

describe("python imports", () => {
  test("every statement form", () => {
    const src = 'from __future__ import annotations\nimport os, sys as system\nfrom .util import helper, Other as O\nfrom pkg.sub import (\n    a,\n    b,\n)\nfrom . import sibling\nx = "import fake_in_string"\n# import fake_in_comment\n';
    expect(extractPyImports(src)).toEqual(["os", "sys", ".util", ".util.helper", ".util.Other", "pkg.sub", "pkg.sub.a", "pkg.sub.b", ".", ".sibling"]);
  });

  test("resolution: relative, absolute from any ancestor, __init__, src layout, and stdlib names stay unresolved", () => {
    const tree = (...paths: string[]) => ({ tree: Object.fromEntries(paths.map((p) => [p, { path: p, kind: "file" }])) }) as never;
    const snap = tree("pkg/__init__.py", "pkg/util.py", "pkg/sub/__init__.py", "pkg/sub/mod.py", "src/lib/core.py", "tests/test_x.py", "os.py");
    expect(resolvePyImport(snap, "pkg/sub/mod.py", ".")).toBe("pkg/sub/__init__.py");
    expect(resolvePyImport(snap, "pkg/sub/mod.py", "..util")).toBe("pkg/util.py");
    expect(resolvePyImport(snap, "pkg/sub/mod.py", "pkg.util")).toBe("pkg/util.py");
    expect(resolvePyImport(snap, "pkg/sub/mod.py", "pkg.sub")).toBe("pkg/sub/__init__.py");
    expect(resolvePyImport(snap, "tests/test_x.py", "lib.core")).toBe("src/lib/core.py");
    expect(resolvePyImport(snap, "pkg/util.py", "requests")).toBeNull();
  });
});

describe("python end to end", () => {
  const files = {
    "app/__init__.py": "",
    "app/service.py": "from .models import Order\n\nclass OrderService:\n    def cancel_order(self, order_id):\n        order = Order.find(order_id)\n        return order.cancel()\n\n    def refund(self, order_id):\n        return 0\n",
    "app/models.py": "class Order:\n    @staticmethod\n    def find(order_id):\n        return Order()\n\n    def cancel(self):\n        return True\n",
    "README.md": "# demo\n",
  };

  test("init indexes .py, focus finds a method by words, slice reads Class.method, imports link modules", () =>
    withProject(files, async (root) => {
      const snap = await init({ root });
      expect(snap.symbols["app/service.py:OrderService.cancel_order"].kind).toBe("method");
      const m = materialize(root, { query: "cancel order", maxTokens: 300, record: false })!;
      expect(m.receipt.kept[0]).toBe("app/service.py");
      expect(m.context).toContain("def cancel_order(self, order_id)");
      const s = sliceSymbol(root, "app/service.py:OrderService.cancel_order", 200);
      expect(s.text).toContain("order.cancel()");
      expect(s.text).not.toContain("def refund");
      expect(sliceSymbol(root, "app/service.py:cancel_order", 200).text).toBe(s.text); // bare method name resolves too
      expect(snap.imports["app/service.py"]).toContain(".models.Order");
      expect(m.receipt.kept).toContain("app/models.py"); // pulled in through the import edge
    }));

  test("the agent guide names Python in the project map", () =>
    withProject(files, async (root) => {
      expect(renderAgents(projectInfo(root))).toContain("`app/` — Python");
    }));
});
