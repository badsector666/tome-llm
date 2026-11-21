/** One tool call, reduced to what loop and fact detection need. Pure; tolerant of any payload shape. */

export type Call = { tool: string; sig: string; ok: boolean; err: string; file?: string; cmd?: string };

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** Real newlines survive: JSON.stringify would escape them and hide "Exit code N" from the line-start check. */
const text = (v: unknown): string =>
  typeof v === "string" ? v : v == null ? "" : typeof v === "object" ? Object.values(v as object).map(text).join("\n") : String(v);

/** The first line that says what went wrong, with paths, numbers and hex ids blurred so repeats compare equal. */
export function errSignature(out: string): string {
  const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
  const line = [...lines].reverse().find((l) => /error|exception|not found|no such|failed|denied|cannot|unable|traceback/i.test(l)) ?? lines.at(-1) ?? "";
  return line.replace(/(\/[\w.@+-]+)+/g, "<p>").replace(/0x[0-9a-f]+|\b\d+\b/gi, "#").replace(/\s+/g, " ").slice(0, 120);
}

const FAIL_OUT = /(^|\n)\s*(exit code:?\s*[1-9]\d*|command not found|traceback \(most recent)/i;

export function toCall(p: any): Call | null {
  const tool = String(p?.tool_name ?? "");
  if (!tool) return null;
  const inp = p.tool_input ?? {};
  const out = text(p.tool_response) + " " + text(p.error);
  const failedEvent = /failure/i.test(String(p.hook_event_name ?? "")) || !!p.error;
  const ok = !failedEvent && p.tool_response?.is_error !== true && !FAIL_OUT.test(out);
  const cmd = typeof inp.command === "string" ? inp.command.replace(/\s+/g, " ").trim().slice(0, 200) : undefined;
  const file = typeof inp.file_path === "string" ? inp.file_path : undefined;
  const body = cmd ?? (file ? `${file}#${hash(text(inp.new_string ?? inp.content ?? inp.offset ?? ""))}` : hash(text(inp)));
  return { tool, sig: `${tool}:${body}`, ok, err: ok ? "" : errSignature(out), file, cmd };
}
