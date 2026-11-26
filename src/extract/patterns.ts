/** Regexes used by the symbol extractor. Declarations match up to their opening "(" so parameter lists may span lines. */

export const IMPORT_SIDE_EFFECT = /\bimport\s*['"]([^'"\n]+)['"]/g;
export const IMPORT_FROM = /\b(?:import|export)\b[^'"`;(=]{0,1200}?\bfrom\s*['"]([^'"\n]+)['"]/g;
export const REQUIRE_RE = /\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

export const ID = "[\\w$]+";
export const FN_START = new RegExp(`\\bfunction\\s*\\*?\\s*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
export const FN_EXPR = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^=]+)?=\\s*(?:async\\s+)?function\\b\\s*\\*?\\s*(?:${ID})?\\s*(?:<[^()]*>)?\\s*\\(`);
export const ARROW_START = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s*)?(?:<[^()]*>\\s*)?\\(`);
export const ARROW_BARE = new RegExp(`\\b(?:const|let|var)\\s+(${ID})\\s*(?::[^;]*?)?=\\s*(?:async\\s+)?(${ID})\\s*=>`);
export const ARROW_TAIL = /^\s*(?::[^=]*)?=>/;
export const CLASS_RE = new RegExp(`\\bclass\\s+(?!extends\\b)(${ID})|\\bclass\\s*(?:extends\\b[^{]*)?\\{`);
export const TYPE_RE = new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:const\\s+)?(?:type|interface|enum)\\s+(${ID})`);
export const CONST_RE = new RegExp(`^export\\s+(?:const|let|var)\\s+(${ID})`);
export const SETTER = /^\s*(?:(?:public|private|protected|static|override|abstract|declare)\s+)*set\s+[#\w$]+\s*\(/;
export const MODS = "(?:(?:public|private|protected|static|async|override|readonly|abstract|declare|get|set)\\s+)*";
export const MEMBER = new RegExp(`^\\s*${MODS}\\*?\\s*([#A-Za-z_$][\\w$]*)\\s*(?:<[^()]*>)?\\s*\\(`);
export const MEMBER_ARROW = new RegExp(`^\\s*${MODS}([#A-Za-z_$][\\w$]*)\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(\\(|${ID})`);

// Object-literal members: the "{" owner comes from the assignment prefix; accessors reuse the set_ convention.
export const OBJ_OWNER = /(?:^|[;{}\s])(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]*)?=\s*$|(?:exports|module\.exports)\.([\w$]+)\s*=\s*$|^\s*=\s*$|(?:module\.)?exports\s*=\s*$|export\s+default\s*$|([\w$]+)\s*:\s*$/;
export const OBJ_METHOD = new RegExp(`^\\s*(?:(?:get|set|async)\\s+|\\*\\s*)*(${ID})\\s*(?:<[^()]*>)?\\s*\\(`);
export const OBJ_PROP = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?\\(`);
export const OBJ_PROP_BARE = new RegExp(`^\\s*(${ID})\\s*:\\s*(?:async\\s+)?(${ID})\\s*=>`);
export const EXPORT_FN = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?(?:function\\b\\s*\\*?\\s*(?:${ID})?\\s*)?(?:<[^()]*>\\s*)?(?:\\(|(${ID})\\s*=>)`);
export const EXPORT_CLASS = new RegExp(`^\\s*(?:module\\.)?exports\\.(${ID})\\s*=\\s*(?:async\\s+)?class\\b`);

