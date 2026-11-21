/** MCP definitions for deterministic ops: refs, rename, check, batch. */

const str = { type: "string" };

export const OPS_TOOLS = [
  { name: "tome_refs", description: "Every use of a name: files and line numbers, capped. Zero model work. Code only; all=true adds strings and comments.", inputSchema: { type: "object", properties: { name: str, all: { type: "boolean" } }, required: ["name"] } },
  {
    name: "tome_rename",
    description: "Rename a symbol everywhere (whole-word). Without apply it is a dry run that reports counts; repeat with apply=true to write. Refuses name collisions.",
    inputSchema: { type: "object", properties: { from: str, to: str, apply: { type: "boolean" }, all: { type: "boolean" } }, required: ["from", "to"] },
  },
  {
    name: "tome_check",
    description: "Run the project's test/typecheck/check/lint/build script and return a short digest: PASS, or FAIL with the first errors and the symbols they are in.",
    inputSchema: { type: "object", properties: { script: str, maxTokens: { type: "number" } } },
  },
  {
    name: "tome_batch",
    description: "Run many ops in one call, all-or-nothing. ops: [{op:'edit',ref,body,expect?} | {op:'insert',ref,body} | {op:'delete',ref} | {op:'replace',path,old,new} | {op:'rename',from,to}].",
    inputSchema: { type: "object", properties: { ops: { type: "array", items: { type: "object" } } }, required: ["ops"] },
  },
];
