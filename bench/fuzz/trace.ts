/** Record writes made through tome's atomic writer so fuzz change detection never rescans the corpus. */
import { normalize } from "path";
import { setWriteHook } from "../../src/snapshot/fsutil.ts";

export const writes = new Set<string>();
export const clearWrites = () => writes.clear();
setWriteHook((p) => writes.add(normalize(p)));
