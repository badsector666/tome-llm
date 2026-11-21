"""Deterministic synthetic agent traces: loops (the guard should speak) and productive work (it must stay silent)."""
import json, random
R = random.Random(7)
def call(tool, args, out="", failed=False): return {"tool": tool, "args": args, "result": out, "failed": failed}
def read(p): return call("Read", {"file_path": p}, "contents of " + p)
def grep(q): return call("Grep", {"pattern": q}, "a.py:1: " + q)
def edit(p, n): return call("Edit", {"file_path": p, "old_string": "x%d" % n, "new_string": "y%d" % n}, "ok")
def sh(c, out="ok", failed=False): return call("Bash", {"command": c}, out, failed)
def fail(c, msg): return sh(c, "Exit code 1\n" + msg, True)
PRE = [read("src/app.py"), grep("handler"), read("src/util.py"), grep("config"), read("tests/test_app.py")]
T = []
def add(name, kind, start, calls): T.append({"name": name, "kind": kind, "loopStart": start, "calls": calls})
add("loop-same-command", "loop", len(PRE),
    PRE + [fail("pytest tests/test_app.py", "bash: pytest: command not found") if i % 2 == 0 else read("README.md") for i in range(30)])
add("loop-same-error-varied-commands", "loop", len(PRE),
    PRE + [fail("python run%d.py --flag %d" % (i, i), "ModuleNotFoundError: No module named 'foo'") for i in range(30)])
c = list(PRE)
for i in range(14): c += [edit("src/app.py", i), fail("python -m pytest -x", "AssertionError: expected 3 got None at line 41")]
add("loop-edit-churn-same-failure", "loop", len(PRE), c)
add("loop-identical-success", "loop", len(PRE), PRE + [sh("ls -la src") for _ in range(30)])
c = list(PRE)
for i in range(10): c += [edit("src/f%d.py" % (i % 4), i), fail("make check", "mypy: error: Incompatible types in assignment")]
add("loop-scatter-same-error", "loop", len(PRE), c)
c = list(PRE)
for i in range(8): c += [edit("src/app.py", i), fail("python -m pytest -x", "AssertionError: case %d expected %s got %s" % (i, "abcdefgh"[i], "ABCDEFGH"[(i * 3) % 8]))]
c += [edit("src/app.py", 99), sh("python -m pytest -x", "8 passed")]
add("ok-test-fix-changing-errors", "productive", -1, c)
c = []
for i in range(20): c += [read("src/m%d.py" % i), grep("symbol%d" % i)]
c += [edit("src/m3.py", 1), sh("python -m pytest", "30 passed")]
add("ok-exploration", "productive", -1, c)
c = list(PRE)
for i in range(5): c += [edit("src/util.py", i), fail("npm test", "FAIL test %d: timeout after %d ms in %s" % (i, 1000 * (i + 1), ["db", "api", "ui", "cache", "auth"][i]))]
c += [edit("src/util.py", 77), sh("npm test", "ok")]
add("ok-hard-debugging-progress", "productive", -1, c)
c = list(PRE) + [fail("pytest", "bash: pytest: command not found"), sh("python -m pytest", "ok")] + [edit("src/app.py", 1), sh("python -m pytest", "ok")]
add("ok-one-env-hiccup", "productive", -1, c)
json.dump(T, open("traces.json", "w"))
print(len(T), "traces")
