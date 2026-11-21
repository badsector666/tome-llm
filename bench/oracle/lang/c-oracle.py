# Ground truth for C/C++: declarations from libclang (clang 18 Python bindings). stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
# API surface = functions/methods (definitions and prototypes), class/struct/union/enum definitions, enumerators, typedefs/aliases, macros, const variables.
# Owner = enclosing class chain (namespaces and extern "C" are transparent); enumerators are owned by their enum only when it is scoped (enum class).
import json, sys, os
import clang.cindex as ci
import glob
_lib = os.environ.get("LIBCLANG") or next(iter(sorted(glob.glob("/usr/lib/llvm-*/lib/libclang*.so*") + glob.glob("/usr/lib/x86_64-linux-gnu/libclang*.so*") + glob.glob("/opt/homebrew/opt/llvm/lib/libclang.dylib") + glob.glob("/usr/local/opt/llvm/lib/libclang.dylib"))), None)
if _lib: ci.Config.set_library_file(_lib)
K = ci.CursorKind
FN = {K.FUNCTION_DECL, K.CXX_METHOD, K.CONSTRUCTOR, K.DESTRUCTOR, K.FUNCTION_TEMPLATE, K.CONVERSION_FUNCTION}
CLS = {K.STRUCT_DECL, K.CLASS_DECL, K.UNION_DECL, K.ENUM_DECL, K.CLASS_TEMPLATE}
TYPES = {K.TYPEDEF_DECL, K.TYPE_ALIAS_DECL}
OPTS = ci.TranslationUnit.PARSE_DETAILED_PROCESSING_RECORD | ci.TranslationUnit.PARSE_INCOMPLETE
def fnlike(c):
    t = list(c.get_tokens())[:2]
    return len(t) == 2 and t[1].spelling == "(" and t[1].extent.start.offset == t[0].extent.end.offset

index = ci.Index.create()
result = {}
for abs_path, rel in json.load(sys.stdin):
    cpp = bool(os.environ.get("ORACLE_CPP")) or abs_path.endswith((".cc", ".cpp", ".cxx", ".hpp", ".hh", ".hxx", ".ipp"))
    args = ["-x", "c++" if cpp else "c", "-ferror-limit=0", "-w", "-I" + os.path.dirname(abs_path), "-I" + os.path.dirname(os.path.dirname(abs_path))] + (["-std=c++17"] if cpp else [])
    try:
        tu = index.parse(abs_path, args=args, options=OPTS)
    except Exception:
        continue
    out = []
    def here(c):
        f = c.location.file
        return f is not None and os.path.realpath(f.name) == os.path.realpath(abs_path)
    def walk(c, owner):
        for ch in c.get_children():
            k = ch.kind
            if k == K.MACRO_DEFINITION:
                if here(ch): out.append(dict(kind="fn" if fnlike(ch) else "const", name=ch.spelling, owner=None, start=ch.location.line, end=ch.extent.end.line))
                continue
            if not here(ch) and k not in (K.NAMESPACE, K.LINKAGE_SPEC): continue
            if k in (K.NAMESPACE, K.LINKAGE_SPEC):
                walk(ch, owner)
            elif k in FN:
                if ch.spelling:
                    sem = ch.semantic_parent
                    o = owner
                    if sem is not None and sem.kind in CLS and sem.spelling: o = ".".join(filter(None, [owner if owner and sem.spelling not in (owner or "").split(".") else None, sem.spelling])) if owner is None or not owner.endswith(sem.spelling) else owner
                    out.append(dict(kind="method" if o else "fn", name=ch.spelling.split("<")[0], owner=o, start=ch.location.line, end=ch.extent.end.line))
            elif k in CLS:
                if not ch.is_definition() or not ch.spelling or "unnamed" in ch.spelling or "anonymous" in ch.spelling: 
                    if ch.is_definition(): walk(ch, owner)
                    continue
                out.append(dict(kind="class", name=ch.spelling, owner=owner, start=ch.location.line, end=ch.extent.end.line))
                if k == K.ENUM_DECL:
                    scoped = ch.is_scoped_enum()
                    for ec in ch.get_children():
                        if ec.kind == K.ENUM_CONSTANT_DECL: out.append(dict(kind="const", name=ec.spelling, owner=(ch.spelling if not owner else owner + "." + ch.spelling) if scoped else owner, start=ec.location.line, end=ec.extent.end.line))
                else:
                    walk(ch, ch.spelling if not owner else owner + "." + ch.spelling)
            elif k in TYPES:
                if ch.spelling: out.append(dict(kind="type", name=ch.spelling, owner=owner, start=ch.location.line, end=ch.extent.end.line))
            elif k == K.VAR_DECL:
                if ch.type.is_const_qualified() and ch.spelling: out.append(dict(kind="const", name=ch.spelling, owner=owner, start=ch.location.line, end=ch.extent.end.line))
            elif k == K.ENUM_DECL or k == K.ENUM_CONSTANT_DECL:
                pass
    walk(tu.cursor, None)
    # anonymous enums at file level: enumerators belong to the enclosing scope
    def anon(c, owner):
        for ch in c.get_children():
            if ch.kind in (K.NAMESPACE, K.LINKAGE_SPEC): anon(ch, owner)
            elif ch.kind == K.ENUM_DECL and here(ch) and (not ch.spelling or "unnamed" in ch.spelling or "anonymous" in ch.spelling):
                for ec in ch.get_children():
                    if ec.kind == K.ENUM_CONSTANT_DECL: out.append(dict(kind="const", name=ec.spelling, owner=owner, start=ec.location.line, end=ec.extent.end.line))
    anon(tu.cursor, None)
    result[rel] = out
print(json.dumps(result))
