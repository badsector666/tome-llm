# Independent reference for the additional native languages: tree-sitter grammars
# (pip: tree-sitter tree-sitter-language-pack). Same API as ts-oracle.py:
# stdin JSON [[abs, rel], ...] -> stdout JSON {rel: [{kind,name,owner,start,end}]}.
# Only the documented API surface is reported: top level + members of types, no function bodies.
import json, sys
from tree_sitter_language_pack import get_parser

LANG = sys.argv[1]
IDENTS = {"identifier", "type_identifier", "simple_identifier", "word", "variable_name", "name", "constructor", "variable", "alias"}


def text(n):
    return n.text.decode("utf8", "replace")


def child(n, *types):
    return next((c for c in n.children if c.type in types), None)


def ident(n):
    if n is None:
        return None
    if n.type in IDENTS:
        return text(n)
    for c in n.children:
        r = ident(c)
        if r:
            return r
    return None


def qualified(n, *types):
    """Name of a dotted/colon node: `M.method` -> ('M', 'method')."""
    node = child(n, *types)
    if node is None:
        return None, None
    parts = [p for p in text(node).replace(":", ".").split(".") if p]
    return (".".join(parts[:-1]) or None), (parts[-1] if parts else None)


class Oracle:
    def __init__(self, lang):
        self.lang = lang
        self.out = []
        self.owner = None

    def add(self, kind, name, owner, node, at=None):
        if not name:
            return
        a = at or node
        self.out.append(dict(kind=kind, name=name, owner=owner,
                             start=a.start_point[0] + 1, end=node.end_point[0] + 1))

    def walk(self, node, owner=None):
        old = self.owner
        self.owner = owner
        self.visit(node)
        self.owner = old

    def visit(self, n):
        t = n.type
        o = self.owner
        if self.lang == "scala":
            if t in ("class_definition", "trait_definition", "object_definition", "enum_definition"):
                nm = ident(child(n, "identifier"))
                if nm:
                    self.add("class", nm, o, n)
                    self.walk_all(n, nm)
                return
            if t in ("function_definition", "function_declaration"):
                self.add("method" if o else "fn", ident(child(n, "identifier")), o, n)
                return
            if t == "type_definition":
                self.add("type", ident(child(n, "type_identifier")), o, n)
                return
            if t == "simple_enum_case":
                self.add("const", ident(child(n, "identifier")), o, n)
                return
            if t in ("template_body", "enum_body", "enum_case_definitions", "compilation_unit"):
                self.walk_all(n, o)
                return
        elif self.lang == "dart":
            if t in ("class_definition", "mixin_declaration", "enum_declaration", "extension_declaration"):
                nm = ident(child(n, "identifier"))
                if nm:
                    self.add("class", nm, o, n)
                    self.walk_all(n, nm)
                return
            if t in ("method_signature", "constructor_signature", "function_signature"):
                nm = None
                for c in n.children:
                    if c.type in ("identifier", "type_identifier"):
                        nm = text(c)
                if nm:
                    self.add("method" if o else "fn", nm.split(".")[-1], o, n)
                return
            if t == "type_alias":
                self.add("type", ident(child(n, "type_identifier")), o, n)
                return
            if t == "enum_constant":
                self.add("const", ident(child(n, "identifier")), o, n)
                return
            if t == "static_final_declaration":
                self.add("const", ident(child(n, "identifier")), o, n)
                return
            if t in ("program", "class_body", "enum_body", "extension_body", "declaration"):
                self.walk_all(n, o)
                return
        elif self.lang == "lua":
            if t == "function_declaration":
                own, nm = qualified(n, "dot_index_expression", "method_index_expression", "identifier")
                if nm is None:
                    nm = ident(child(n, "identifier"))
                self.add("method" if own else "fn", nm, own, n)
                return
            if t == "function_definition":
                p = n.parent
                while p is not None and p.type != "assignment_statement":
                    p = p.parent
                if p is not None:
                    own, nm = qualified(p, "dot_index_expression", "variable_list")
                    if nm is None:
                        nm = ident(child(p, "variable_list"))
                    self.add("method" if own else "fn", nm, own, n)
                return
            if t == "chunk":
                self.walk_all(n, o)
                return
        elif self.lang == "shell":
            if t == "function_definition":
                self.add("fn", ident(child(n, "word")), o, n)
                return
            if t == "declaration_command":
                head = text(n.children[0]) if n.children else ""
                mods = " ".join(text(c) for c in n.children if c.type == "word")
                if head == "readonly" or (head in ("declare", "typeset", "export") and "-r" in mods):
                    for a in (c for c in n.children if c.type == "variable_assignment"):
                        self.add("const", ident(child(a, "variable_name")), o, a)
                return
            if t == "program":
                self.walk_all(n, o)
                return
        elif self.lang == "zig":
            if t == "variable_declaration":
                nm = ident(child(n, "identifier"))
                st = child(n, "struct_declaration", "enum_declaration", "union_declaration", "opaque_declaration")
                if st is not None:
                    self.add("class", nm, o, st, n)
                    self.walk_all(st, nm)
                else:
                    self.add("const", nm, o, n)
                return
            if t == "function_declaration":
                self.add("method" if o else "fn", ident(child(n, "identifier")), o, n)
                return
            if t in ("source_file", "struct_declaration", "enum_declaration", "union_declaration", "opaque_declaration"):
                self.walk_all(n, o)
                return
        elif self.lang == "elixir":
            if t == "call":
                head = child(n, "identifier")
                if head is None:
                    return
                kw = text(head)
                if kw in ("defmodule", "defprotocol", "defimpl", "defexception"):
                    args = child(n, "arguments")
                    nm = ident(child(args, "alias")) if args is not None else None
                    if nm:
                        self.add("class", nm.split(".")[-1], o, n)
                        self.walk_all(n, nm.split(".")[-1])
                    return
                if kw in ("def", "defp", "defmacro", "defmacrop"):
                    args = child(n, "arguments")
                    nm = ident(child(args, "call", "identifier")) if args is not None else None
                    self.add("method" if o else "fn", nm, o, n)
                    return
            if t in ("source", "do_block"):
                self.walk_all(n, o)
                return
        elif self.lang == "haskell":
            if t in ("data_type", "newtype", "class", "type_synonym"):
                nm = ident(child(n, "name"))
                if nm:
                    self.add("type" if t == "type_synonym" else "class", nm, o, n)
                    if t in ("data_type", "newtype"):
                        for c in n.children:
                            if c.type in ("data_constructors", "newtype_constructor"):
                                for d in c.children:
                                    if d.type == "data_constructor":
                                        self.add("const", ident(child(d, "prefix", "constructor")), nm, d)
                    if t == "class":
                        self.walk_all(n, nm)
                return
            if t == "function":
                self.add("method" if o else "fn", ident(child(n, "variable")), o, n)
                return
            if t in ("haskell", "declarations", "class_declarations"):
                self.walk_all(n, o)
                return

    def walk_all(self, n, owner):
        for c in n.children:
            self.walk(c, owner)


GRAMMAR = {"scala": "scala", "dart": "dart", "lua": "lua", "shell": "bash",
           "zig": "zig", "elixir": "elixir", "haskell": "haskell"}
parser = get_parser(GRAMMAR[LANG])
result = {}
for abs_path, rel in json.load(sys.stdin):
    try:
        with open(abs_path, "rb") as fh:
            src = fh.read()
        tree = parser.parse(src)
        if tree.root_node.has_error:
            continue  # grammar error recovery makes the reference unreliable: not graded
        o = Oracle(LANG)
        o.walk(tree.root_node)
        result[rel] = o.out
    except Exception:
        continue
print(json.dumps(result))
