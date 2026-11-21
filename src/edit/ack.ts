/** Terse acknowledgements and short content hashes: replies a model has nothing to paraphrase in. */

import { createHash } from "crypto";

export type EditResult = { ok: boolean; text: string; path?: string; name?: string; hash?: string };

export const hashText = (s: string): string => createHash("sha1").update(s).digest("hex").slice(0, 8);

export const fail = (text: string, path?: string): EditResult => ({ ok: false, text, path });

export function ack(kind: string, path: string, name: string | undefined, from: [number, number], to: [number, number], added: number, removed: number, hash: string): EditResult {
  const at = name ? `${path}:${name}` : path;
  const delta = `+${added}/-${removed}`;
  return { ok: true, path, name, hash, text: `ok ${kind} ${at} L${from[0]}-${from[1]}→L${to[0]}-${to[1]} ${delta} h:${hash}` };
}
