/** Word lists behind the lane classifier. Plain data: extend a list, do not touch the logic. */

const any = (words: string[]) => `(?:${words.join("|")})`;
const polite = "(?:please\\s+|can you\\s+|could you\\s+|let's\\s+|we should\\s+|i (?:want|need) to\\s+)?";
const lead = (verbs: string[]) => new RegExp(`^\\s*${polite}${any(verbs)}\\b`, "i");
const word = (words: string[]) => new RegExp(`\\b${any(words)}\\b`, "i");

export const TEST = word(["tests?", "specs?", "coverage"]);
export const RENAME = word(["rename", "change the name of"]);
export const RENAME_LEAD = lead(["rename", "change the name of"]);
export const TEST_LEAD = lead(["cover", "verify", "assert", "mock", "stub", "test"]);
export const DEBUG_LEAD = lead(["investigate", "debug", "diagnose", "troubleshoot", "reproduce", "look into", "figure out", "find out why", "track(?:ing)? down", "hunt(?:ing)? down", "chase"]);
/** A question about why something misbehaves is a bug report; "why was X named…" stays a lookup. */
export const WHY_DEBUG = lead(["why\\s+(?:is|are|do|does|did|can|could|won't|doesn't|isn't|aren't)"]);

/** Imperative verbs that ask for new or changed code. `show` only when not "show me". */
export const EDIT_LEAD = lead(["add", "implement", "create", "write", "make", "support", "improve", "extend", "use", "convert", "cache", "increase", "decrease", "wire", "split", "default", "send", "throttle", "debounce", "enable", "disable", "switch", "validate", "expose", "inline", "tighten", "show(?! me)", "limit", "round", "sort", "handle", "document", "allow", "move", "extract", "rewrite", "refactor", "remove", "delete", "replace", "update", "change", "modify", "simplify", "optimi[sz]e", "clean", "bump", "upgrade", "set", "apply", "introduce", "migrate", "port", "include", "require", "prevent", "ensure", "restrict", "reduce", "reorder", "group", "merge", "combine", "hide", "display", "render", "print", "format", "normali[sz]e", "escape", "sanitize", "paginate", "log", "read", "load", "store", "persist", "wrap", "pass", "return", "throw", "rework", "rename the", "turn", "let", "prefix", "accept", "truncate", "trim", "strip", "lowercase", "uppercase", "capitali[sz]e", "append", "prepend", "flatten", "dedupe", "deduplicate", "parse", "serialize", "redact", "mask", "rotate", "generate", "emit", "stop", "skip", "drop", "treat", "fall back", "default to", "cap", "swap", "pin", "bound"]);

export const REVIEW = word(["review", "uncommitted", "my changes", "working tree", "diff", "patch", "prs?", "pull request", "staged", "what (?:i |we )?(?:changed|modified|touched)", "(?:i|we) (?:changed|modified|touched|edited)", "changed since", "what (?:files |changes )?(?:did )?(?:i|we) (?:change|modify|touch|edit)", "modified today", "(?:safe|ready|good|ok) to (?:merge|ship|release|deploy|land)", "feedback on (?:this|my)"]);
export const LOOKUP_LEAD = lead(["where", "what", "which", "who", "how (?:does|is|are|do (?:i|we)|big|many|much)", "show me", "tell me", "walk me", "explain", "describe", "summari[sz]e", "overview", "list", "find", "locate", "trace", "see how", "is there", "are there", "does", "do we", "can you explain", "why was"]);

const sym = (words: string[]) => new RegExp(`\\b${any(words)}\\b`, "i");
/** A report of a deviation in a measured value or observable output, often with no error word at all. */
export const MEASURE = sym([
  "off by (?:a|an|one|two|three|four|five|\\d+|some|several)\\b", "(?:short|over|under|out) by",
  "drift(?:s|ed|ing)?", "climb(?:s|ed|ing)?", "spike(?:s|d)?", "creep(?:s|ing)?", "crept",
  "expire(?:s|d|ing)?\\s+(?:immediately|instantly|early|too soon|right away)",
  "come out (?:stretched|blurry|distorted|squashed|wrong|short|empty|black|blank)",
  "stretched", "distorted", "blurry", "squashed", "truncated", "cut off",
  "double (?:charges?|charged|charging|bookings?|submits?|emails?|entries|rows)",
  "twice as (?:long|slow|fast|much|many|big)", "half as (?:long|fast|much|many|big)",
  "runs? (?:fast|slow|late|early)", "running (?:fast|slow|late|early|behind)",
  "reset(?:s|ting)? on every", "grows? until", "climbs? until",
]);
/** Symptoms that make a goal a bug report even without the word "bug". HARD ones win over a plain statement; SOFT ones lose to a question lead. */
export const HARD_DEBUG = sym(["stack ?trace", "crash(?:es|ing)?", "exceptions?", "segfault", "panic", "nan", "null pointer", "fail(?:s|ing|ed|ures?)?", "broken", "not working", "regression", "hangs?", "freez(?:es|ing)", "leaks?", "race condition", "stack overflow", "unhandled", "off by one", "does nothing", "do nothing", "nothing happens", "doesn't", "does not", "won't", "can't", "cannot", "twice", "duplicates?", "breaks?", "broke", "typeerror", "referenceerror", "\\w*error:"]);
export const SOFT_DEBUG = sym(["timeouts?", "intermittent", "flaky", "stale", "disconnects?", "wrong", "incorrect", "unexpected", "keeps? \\w+ing", "memory usage", "[45]\\d\\d", "red"]);
/** Failure described as a statement ("uploads are silently dropped"): the last resort before a plain lookup. */
export const SYMPTOM = sym(["never", "nothing", "silently", "dropped", "skips?", "skipped", "disappear(?:s|ed)?", "flash(?:es)?", "backwards", "chokes?", "died", "dies", "dead", "deadlock", "undefined", "exit code", "\\w+Error", "sometimes", "occasionally", "empty", "no results", "slow(?:er)?", "late", "missing", "lost", "stuck", "terminates?", "another user's", "wrong"]);
/** A goal that opens with a noun phrase instead of a verb or a question is a statement about the system, i.e. a bug report. */
export const STATEMENT = new RegExp("^\\s*(?:the|a|an|some|my|our|this|that|these|those|it|they|users?|customers?|clients?|people|everyone|nobody|no one|all|every|sometimes|when|after|if|on)\\b", "i");
export const WEAK_DEBUG = word(["bugs?", "errors?", "exceptions?"]);
export const EDIT = word(["add", "change", "update", "implement", "fix", "refactor", "remove", "delete", "replace", "create", "write", "make", "modify", "support", "move", "optimi[sz]e", "clean up", "bump", "upgrade", "rewrite", "extract", "rework", "simplify"]);
