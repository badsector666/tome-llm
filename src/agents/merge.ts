/** Insert or refresh ONE managed block inside a file the user owns. Everything outside the block is never touched. */

export const BEGIN = "<!-- tome:begin -->";
export const END = "<!-- tome:end -->";

export type MergeAction = "created" | "appended" | "updated" | "unchanged";
export type Merged = { text: string; action: MergeAction; warning?: string };

/** Complete BEGIN..END spans; a BEGIN with no END before the next BEGIN is "dangling" and left alone. */
function findBlocks(t: string): { spans: [number, number][]; dangling: boolean } {
  const spans: [number, number][] = [];
  let dangling = false;
  let from = 0;
  for (;;) {
    const b = t.indexOf(BEGIN, from);
    if (b < 0) break;
    const e = t.indexOf(END, b + BEGIN.length);
    const nextBegin = t.indexOf(BEGIN, b + BEGIN.length);
    if (e < 0 || (nextBegin >= 0 && nextBegin < e)) {
      dangling = true;
      from = b + BEGIN.length;
      continue;
    }
    spans.push([b, e + END.length]);
    from = e + END.length;
  }
  return { spans, dangling };
}

/**
 * `existing` null → create (with `header` before the block). Otherwise: replace the first managed block in place,
 * drop duplicates, or append one at the end. Keeps the file's BOM and line endings; never edits outside the block.
 */
export function mergeBlock(existing: string | null, body: string, header = ""): Merged {
  const lines = body.replace(/\r\n/g, "\n").trimEnd().split("\n");
  const block = (eol: string) => [BEGIN, ...lines, END].join(eol);

  if (existing === null || existing === "") {
    return { text: `${header ? header + "\n\n" : ""}${block("\n")}\n`, action: "created" };
  }
  const bom = existing.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = bom ? existing.slice(1) : existing;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const { spans, dangling } = findBlocks(text);
  const warning = dangling ? "an unterminated tome block was left untouched" : undefined;

  let out: string;
  let action: MergeAction;
  if (!spans.length) {
    out = text.endsWith("\n") ? text : text + eol;
    if (!out.endsWith(eol + eol) && !out.endsWith("\n\n")) out += eol; // blank line before our block
    out += block(eol) + eol;
    action = "appended";
  } else {
    out = "";
    let pos = 0;
    spans.forEach(([s, e], i) => {
      out += text.slice(pos, s) + (i === 0 ? block(eol) : "");
      pos = e;
      if (i > 0 && text.startsWith(eol, pos)) pos += eol.length; // a dropped duplicate takes its line break with it
    });
    out += text.slice(pos);
    action = bom + out === existing ? "unchanged" : "updated";
  }
  return { text: bom + out, action, warning };
}
