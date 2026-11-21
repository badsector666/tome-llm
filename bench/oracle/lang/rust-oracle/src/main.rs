// Ground truth for Rust: declarations from `syn` (a full Rust parser). stdin: JSON [[abs, rel], ...]; stdout: JSON {rel: [{kind,name,owner,start,end}]}.
// API surface = fns, structs/enums/unions/traits/type aliases/consts/statics (also in inline `mod`), impl and trait methods (owner = type or trait name).
use proc_macro2::Span;
use serde_json::{json, Value};
use std::io::Read;
use syn::spanned::Spanned;
use syn::{ImplItem, Item, TraitItem};

fn line(s: Span) -> usize { s.start().line }
fn end(s: Span) -> usize { s.end().line }
fn rec(kind: &str, name: String, owner: &Option<String>, id: Span, whole: Span) -> Value {
    json!({"kind": kind, "name": name, "owner": owner, "start": line(id), "end": end(whole)})
}
fn ty_name(t: &syn::Type) -> Option<String> {
    match t {
        syn::Type::Path(p) => p.path.segments.last().map(|s| s.ident.to_string()),
        syn::Type::Reference(r) => ty_name(&r.elem),
        _ => None,
    }
}
fn walk(items: &[Item], out: &mut Vec<Value>) {
    for it in items {
        match it {
            Item::Fn(f) => out.push(rec("fn", f.sig.ident.to_string(), &None, f.sig.ident.span(), f.span())),
            Item::Struct(s) => out.push(rec("class", s.ident.to_string(), &None, s.ident.span(), s.span())),
            Item::Enum(s) => out.push(rec("class", s.ident.to_string(), &None, s.ident.span(), s.span())),
            Item::Union(s) => out.push(rec("class", s.ident.to_string(), &None, s.ident.span(), s.span())),
            Item::Trait(t) => {
                out.push(rec("class", t.ident.to_string(), &None, t.ident.span(), t.span()));
                for m in &t.items { if let TraitItem::Fn(f) = m { out.push(rec("method", f.sig.ident.to_string(), &Some(t.ident.to_string()), f.sig.ident.span(), f.span())); } }
            }
            Item::Type(t) => out.push(rec("type", t.ident.to_string(), &None, t.ident.span(), t.span())),
            Item::Const(c) => out.push(rec("const", c.ident.to_string(), &None, c.ident.span(), c.span())),
            Item::Static(c) => out.push(rec("const", c.ident.to_string(), &None, c.ident.span(), c.span())),
            Item::Impl(i) => {
                if let Some(owner) = ty_name(&i.self_ty) {
                    for m in &i.items { if let ImplItem::Fn(f) = m { out.push(rec("method", f.sig.ident.to_string(), &Some(owner.clone()), f.sig.ident.span(), f.span())); } }
                }
            }
            Item::Mod(m) => { if let Some((_, inner)) = &m.content { walk(inner, out); } }
            _ => {}
        }
    }
}
fn main() {
    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).unwrap();
    let pairs: Vec<(String, String)> = serde_json::from_str(&input).unwrap();
    let mut result = serde_json::Map::new();
    for (abs, rel) in pairs {
        let Ok(src) = std::fs::read_to_string(&abs) else { continue };
        let Ok(file) = syn::parse_file(&src) else { continue };
        let mut out = vec![];
        walk(&file.items, &mut out);
        result.insert(rel, Value::Array(out));
    }
    println!("{}", Value::Object(result));
}
