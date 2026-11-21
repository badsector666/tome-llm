/** Minimal zero-dep MCP server over stdio (newline-delimited JSON-RPC). */

import { logCall } from "../../stats/log.ts";
import { TOOLS } from "./definitions.ts";
import { handleTool } from "./handlers.ts";
import { VERSION } from "../../version.ts";

export type Rpc = {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: any;
  result?: any;
  error?: { code: number; message: string };
};

/** Pure request → response mapping (null = nothing to send). Exported for tests. */
const validId = (id: unknown) => id === undefined || id === null || typeof id === "string" || typeof id === "number";

export async function handleRpc(req: Rpc, root: string): Promise<Rpc | null> {
  if (typeof req !== "object" || req === null || Array.isArray(req)) {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!validId(req.id) || (req.method !== undefined && typeof req.method !== "string")) {
    return { jsonrpc: "2.0", id: validId(req.id) ? req.id : null, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!req.method) return null;
  const ok = (result: any): Rpc => ({ jsonrpc: "2.0", id: req.id, result });
  const err = (code: number, message: string): Rpc => ({ jsonrpc: "2.0", id: req.id, error: { code, message } });

  switch (req.method) {
    case "initialize":
      return ok({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "tome", version: VERSION },
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call":
      try {
        const result = await handleTool(req.params?.name, req.params?.arguments, root);
        logCall(root, String(req.params?.name), req.params?.arguments, result);
        return ok({
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          ...(result?.error ? { isError: true } : {}),
        });
      } catch (e: any) {
        return err(-32000, e?.message || String(e));
      }
    default:
      if (req.method.startsWith("notifications/") || req.id === undefined) return null;
      return err(-32601, "Method not found");
  }
}

export async function runMcp(root: string = process.cwd()): Promise<void> {
  process.env.TOME_SESSION ??= `mcp${process.pid}`; // A/B/C choices belong to this connection
  const { stdin, stdout } = process;
  stdin.setEncoding("utf8");
  let buf = "";
  const inflight = new Set<Promise<void>>();
  const send = (msg: Rpc) => stdout.write(JSON.stringify(msg) + "\n");

  const handleLine = async (line: string) => {
    if (!line.trim()) return;
    let req: Rpc;
    try {
      req = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    let res: Rpc | null;
    try {
      res = await handleRpc(req, root);
    } catch (e: any) {
      res = { jsonrpc: "2.0", id: validId(req?.id) ? req.id : null, error: { code: -32603, message: e?.message || "Internal error" } };
    }
    if (res) send(res);
  };
  const dispatch = (line: string) => {
    const p = handleLine(line).finally(() => inflight.delete(p));
    inflight.add(p);
  };

  stdin.on("data", (chunk: string) => {
    buf += chunk;
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) dispatch(line);
  });

  await new Promise<void>((resolve) => stdin.on("end", resolve));
  if (buf.trim()) dispatch(buf); // a final message without a trailing newline is still a message
  await Promise.allSettled([...inflight]); // answer everything already received before exiting
}
