/** MCP tool definitions (schemas only; handlers live in handlers.ts). */

import { LANE_TOOLS } from "./definitions-lane.ts";
import { OPS_TOOLS } from "./definitions-ops.ts";

const NONE = { type: "object", properties: {} };

export const TOOLS = [
  { name: "tome_detect", description: "Check if Tome is ready for the current codebase", inputSchema: NONE },
  {
    name: "tome_init",
    description: "Initialize or force-rebuild the Tome snapshot",
    inputSchema: { type: "object", properties: { force: { type: "boolean" }, human: { type: "boolean" } } },
  },
  {
    name: "tome_update",
    description: "Incrementally update snapshot (only changed files)",
    inputSchema: { type: "object", properties: { human: { type: "boolean" } } },
  },
  { name: "tome_position", description: "Get the ultra-compact position string for the LLM", inputSchema: NONE },
  {
    name: "tome_focus",
    description: "Materialize minimal context under a token budget",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        maxTokens: { type: "number" },
        paths: { type: "array", items: { type: "string" } },
      },
    },
  },
  {
    name: "tome_slice",
    description: "Read one symbol body (path:symbol) or the head of a file under a token budget",
    inputSchema: {
      type: "object",
      properties: { ref: { type: "string" }, maxTokens: { type: "number" } },
      required: ["ref"],
    },
  },
  {
    name: "tome_cascade",
    description: "Multi-pass focus (survey → select → isolate) for a purpose under one token budget",
    inputSchema: {
      type: "object",
      properties: {
        purpose: { type: "string" },
        maxTokens: { type: "number" },
        def: { type: "string", description: "Path to a JSON cascade definition inside the project root" },
        definition: { type: ["object", "string"], description: "Inline cascade definition (object or JSON string)" },
        fullSkeleton: { type: "boolean", description: "Append full skeletons of the selected files" },
      },
    },
  },
  {
    name: "tome_diff",
    description: "Diff-aware context: changed symbols with bodies, files that import them, tests to run (working tree vs HEAD, or vs merge-base of base)",
    inputSchema: { type: "object", properties: { base: { type: "string" }, maxTokens: { type: "number" } } },
  },
  { name: "tome_git_delta", description: "Get current git dirty files and HEAD", inputSchema: NONE },
  ...LANE_TOOLS,
  ...OPS_TOOLS,
];
