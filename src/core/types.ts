/** Core types for Tome. Keep minimal. */

export type NodeKind = "file" | "dir";

export type TreeNode = {
  path: string;
  kind: NodeKind;
  hash: string;
  size: number;
  mtime?: number;
  ctime?: number; // change time: unlike mtime it cannot be restored by touch -r / rsync -t / cp -p
  children?: string[]; // relative paths for dirs
};

export type SymbolLoc = {
  path: string;
  name: string;
  kind: "fn" | "method" | "class" | "type" | "const" | "export";
  sig: string; // compact signature only
  start: number; // 1-based first line
  end: number; // 1-based last line (inclusive)
};

export type Snapshot = {
  root: string;
  created: number;
  hash: string; // content-address of whole tree
  schema?: number; // extraction layout version; older snapshots are rebuilt
  tree: Record<string, TreeNode>; // path → node (plain object for JSON)
  symbols: Record<string, SymbolLoc>; // "path:name" → loc
  imports: Record<string, string[]>; // path → imported paths
  docs?: Record<string, string>; // path → header comment + first doc lines of its symbols (ranking words)
  projectModules?: Record<string, string>; // "cs:namespace"/"swift:module" → source dir, parsed at snapshot time
  stats: { files: number; symbols: number; bytes: number };
};

/** The only object that should travel between LLM turns. */
export type Position = {
  snapshotHash: string;
  focus: string[]; // paths or "path:symbol"
  delta: string[]; // changed paths since last (empty = clean)
  budget: number; // remaining tokens for materialization
  ts: number;
};

export type DetectResult = {
  ready: boolean;
  root: string;
  snapshotHash?: string;
  ageMs?: number;
  message: string;
};

export type InitOptions = {
  root?: string;
  force?: boolean;
  human?: boolean; // optional human-readable summary
};
