# Independent reference for languages with no installed compiler front end: tree-sitter grammars (pip: tree-sitter, tree-sitter-language-pack).
# usage: python3 ts-oracle.py <csharp|kotlin|swift>   stdin: JSON [[abs, rel], ...]   stdout: JSON {rel: [{kind,name,owner,start,end}]}
# Same API surface as the native extractors: top level + members of types; function bodies are not entered; namespaces are transparent.
import json, sys
from tree_sitter_language_pack import get_parser

LANG = sys.argv[1]
GRAMMAR = {"csharp": "csharp", "kotlin": "kotlin", "swift": "swift", }[LANG]
CFG = {
    "csharp": dict(types={"class_declaration", "struct_declaration", "interface_declaration", "record_declaration", "record_struct_declaration", "enum_declaration"},
                   transparent={"namespace_declaration", "file_scoped_namespace_declaration"},
                   fns={"method_declaration", "constructor_declaration", "destructor_declaration", "operator_declaration", "conversion_operator_declaration", "property_declaration"},
                   aliases={"delegate_declaration"}, entries={"enum_member_declaration"}),
    "kotlin": dict(types={"class_declaration", "object_declaration"}, transparent={"companion_object"}, fns={"function_declaration"}, aliases={"type_alias"}, entries={"enum_entry"}),
    "swift": dict(types={"class_declaration", "protocol_declaration"}, transparent=set(), fns={"function_declaration", "init_declaration", "protocol_function_declaration"}, aliases={"typealias_declaration"}, entries={"enum_entry"}),
}[LANG]
IDENTS = {"identifier", "type_identifier", "simple_identifier"}

def text(n): return n.text.decode("utf8", "replace")

def name_node(n):
    f = n.child_by_field_name("name")
    if f is not None: return f
    for c in n.children:
        if c.type in IDENTS: return c
    return None

def name_of(n):
    f = name_node(n)
    return text(f).split(".")[-1].split("<")[0].strip() if f is not None else None

def clean(n):
    # A declaration is trustworthy only if the parser recovered it without ERROR/missing nodes.
    # This lets files with #if-split braces contribute their intact declarations instead of being dropped.
    return n.type != "ERROR" and not n.is_missing and all(clean(c) for c in n.children)

def run(src, parser):
    tree = parser.parse(src)
    out = []
    def add(kind, name, owner, node, at=None):
        if not clean(node): return
        a = at or node
        out.append(dict(kind=kind, name=name, owner=owner, start=a.start_point[0] + 1, end=node.end_point[0] + 1))
    def is_const_prop(n):
        mods = " ".join(text(c) for c in n.children if c.type in ("modifiers", "modifier"))
        if LANG == "csharp": return "const" in mods.split() or ("static" in mods.split() and "readonly" in mods.split())
        return LANG == "kotlin" and "const" in mods.split()
    def walk(node, owner):
        for c in node.children:
            t = c.type
            if t in CFG["transparent"]:
                walk(c, owner)
            elif t in CFG["types"]:
                nm = name_of(c)
                kind_kw = c.child_by_field_name("declaration_kind")
                ext = LANG == "swift" and kind_kw is not None and text(kind_kw) == "extension"
                if nm:
                    q = f"{owner}.{nm}" if owner else nm
                    if not ext: add("class", nm, owner, c, name_node(c) or c)
                    walk(c, nm if ext and not owner else q)
                else: walk(c, owner)
            elif t in CFG["fns"]:
                nm = "init" if t == "init_declaration" else name_of(c)
                if nm: add("method" if owner else "fn", nm, owner, c, name_node(c) or c)
            elif t in CFG["aliases"]:
                nm = name_of(c)
                if nm: add("type", nm, owner, c, name_node(c) or c)
            elif t in CFG["entries"]:
                names = [text(x) for x in c.children if x.type in IDENTS] if LANG == "swift" else [name_of(c)]
                for nm in names:
                    if nm: add("const", nm, owner, c)
            elif t in ("field_declaration", "property_declaration") and is_const_prop(c):
                for d in c.children:
                    for v in ([d] if d.type == "variable_declaration" and LANG == "kotlin" else [x for x in d.children if x.type in ("variable_declarator",)] if d.type == "variable_declaration" else []):
                        nm = name_of(v)
                        if nm: add("const", nm, owner, c)
            elif t in ("declaration_list", "class_body", "enum_class_body", "template_body", "enum_body", "enum_case_definitions", "protocol_body", "enum_member_declaration_list", "compilation_unit", "source_file"):
                walk(c, owner)
    walk(tree.root_node, None)
    return out

parser = get_parser(GRAMMAR)
result = {}
for abs_path, rel in json.load(sys.stdin):
    try:
        with open(abs_path, "rb") as fh: src = fh.read()
        r = run(src, parser)
        if r is not None: result[rel] = r
    except Exception:
        continue
print(json.dumps(result))
