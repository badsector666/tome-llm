"""Ground truth for Python: declarations from the real `ast` module (stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [...]}).
API surface = module-level defs/classes/UPPER_CASE constants (also inside module-level if/try/with/for/while/match) and
class members. Nested functions are not API surface. `--names` instead lists every declared name at any depth."""
import ast, json, re, sys

sys.setrecursionlimit(20000)
UPPER = re.compile(r"^[A-Z][A-Z0-9_]*$")


def bodies(st):
    out = [getattr(st, a) for a in ("body", "orelse", "finalbody") if isinstance(getattr(st, a, None), list)]
    out += [h.body for h in getattr(st, "handlers", None) or []]
    out += [c.body for c in getattr(st, "cases", None) or []]
    return out


def walk(body, owner, out):
    for st in body:
        end = getattr(st, "end_lineno", None) or st.lineno
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out.append(dict(kind="method" if owner else "fn", name=st.name, owner=owner, start=st.lineno, end=end))
        elif isinstance(st, ast.ClassDef):
            out.append(dict(kind="class", name=st.name, owner=owner, start=st.lineno, end=end))
            walk(st.body, (owner + "." if owner else "") + st.name, out)
        elif isinstance(st, (ast.Assign, ast.AnnAssign)) and not owner:
            for t in (st.targets if isinstance(st, ast.Assign) else [st.target]):
                if isinstance(t, ast.Name) and UPPER.match(t.id):
                    out.append(dict(kind="const", name=t.id, owner=None, start=st.lineno, end=end))
        elif type(st).__name__ in ("If", "Try", "TryStar", "With", "AsyncWith", "For", "AsyncFor", "While", "Match"):
            for b in bodies(st):
                walk(b, owner, out)


def names(tree):
    out = set()
    for n in ast.walk(tree):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            out.add(n.name)
        elif isinstance(n, (ast.Assign, ast.AnnAssign)):
            for t in (n.targets if isinstance(n, ast.Assign) else [n.target]):
                if isinstance(t, ast.Name):
                    out.add(t.id)
    return sorted(out)


mode_names = "--names" in sys.argv
result = {}
for abs_path, rel in json.load(sys.stdin):
    try:
        with open(abs_path, "rb") as f:
            tree = ast.parse(f.read())
    except (SyntaxError, ValueError, RecursionError, MemoryError, OSError):
        continue  # Python 2 code, broken files: nothing to grade
    if mode_names:
        result[rel] = names(tree)
    else:
        out = []
        walk(tree.body, None, out)
        result[rel] = out
json.dump(result, sys.stdout)
