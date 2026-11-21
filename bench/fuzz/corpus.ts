/** Real code to fuzz: this repo's own TypeScript plus small Python, Go, Java and Ruby files, copied into a throwaway project and indexed. */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, relative } from "path";
import { init } from "../../src/snapshot/init.ts";

const SAMPLES: Record<string, string> = {
  "py/app.py": "import os\n\ndef load(path, mode='r'):\n    with open(path, mode) as f:\n        return f.read()\n\ndef parse(text):\n    out = []\n    for line in text.split('\\n'):\n        if line:\n            out.append(line.strip())\n    return out\n\nclass Store:\n    def __init__(self):\n        self.items = {}\n\n    def put(self, k, v):\n        self.items[k] = v\n        return v\n",
  "go/main.go": "package main\n\nimport \"fmt\"\n\nfunc add(a int, b int) int {\n\treturn a + b\n}\n\nfunc greet(name string) string {\n\treturn fmt.Sprintf(\"hi %s\", name)\n}\n\ntype Box struct {\n\tv int\n}\n\nfunc (b *Box) Get() int {\n\treturn b.v\n}\n",
  "c/util.c": "#include <stdio.h>\n\nint clamp(int v, int lo, int hi) {\n  if (v < lo) return lo;\n  if (v > hi) return hi;\n  return v;\n}\n\nint twice(int n) {\n  return n * 2;\n}\n",
  "rs/lib.rs": "pub fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n\npub fn label(s: &str) -> String {\n    format!(\"[{}]\", s)\n}\n",
  "php/cart.php": "<?php\nfunction total($items) {\n  $sum = 0;\n  foreach ($items as $i) {\n    $sum += $i;\n  }\n  return $sum;\n}\n\nfunction label($s) {\n  return \"[\" . $s . \"]\";\n}\n",
  "java/Calc.java": "public class Calc {\n  public int add(int a, int b) {\n    return a + b;\n  }\n\n  public String label(String s) {\n    return \"[\" + s + \"]\";\n  }\n\n  static int twice(int n) {\n    return n * 2;\n  }\n}\n",
  "rb/shop.rb": "class Shop\n  def initialize\n    @items = []\n  end\n\n  def add(item)\n    @items << item\n    item\n  end\n\n  def total\n    @items.sum { |i| i[:price] }\n  end\nend\n",
};

export async function buildCorpus(srcRoot: string): Promise<{ root: string; files: string[] }> {
  const root = mkdtempSync(join(tmpdir(), "tome-fuzz-"));
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
  const put = (rel: string, text: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); return rel; };
  const files = [...walk(join(srcRoot, "src")).map((p) => put(relative(srcRoot, p), readFileSync(p, "utf8"))), ...Object.entries(SAMPLES).map(([p, t]) => put(p, t))];
  await init({ root });
  return { root, files };
}
