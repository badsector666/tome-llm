/** MCP definitions for the rails: task lanes and guarded edits. */

const str = { type: "string" };

export const LANE_TOOLS = [
  {
    name: "tome_task",
    description: "START HERE. Give the goal in plain words; returns the lane, budgeted context, exact next calls and A/B/C choices. No planning needed.",
    inputSchema: { type: "object", properties: { goal: str, maxTokens: { type: "number" } }, required: ["goal"] },
  },
  {
    name: "tome_edit",
    description: "Replace ONE symbol body (ref = path:symbol or A/B/C). Send only the new body, never the whole file. Pass expect = hash from tome_slice; verify=true runs typecheck and rolls back if it breaks. Replies with a one-line ack.",
    inputSchema: { type: "object", properties: { ref: str, body: str, expect: str, verify: { type: "boolean" } }, required: ["ref", "body"] },
  },
  {
    name: "tome_insert",
    description: "Add a NEW symbol (function, class, const) after the symbol at ref. Send only the new code.",
    inputSchema: { type: "object", properties: { ref: str, body: str }, required: ["ref", "body"] },
  },
  {
    name: "tome_delete",
    description: "Delete one symbol. Refused while it is still used elsewhere (pass force=true to override).",
    inputSchema: { type: "object", properties: { ref: str, force: { type: "boolean" } }, required: ["ref"] },
  },
  {
    name: "tome_replace",
    description: "Replace a string that occurs exactly once in a file. Rejected if it unbalances brackets/quotes (force=true overrides). Replies with a one-line ack.",
    inputSchema: { type: "object", properties: { path: str, old: str, new: str, force: { type: "boolean" } }, required: ["path", "old", "new"] },
  },
];
