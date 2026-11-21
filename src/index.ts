/** Public API for Tome. Zero-dep. */

export { VERSION } from "./version.ts";

// snapshot
export { detect } from "./snapshot/detect.ts";
export { getTomeDir, getSnapshotPath } from "./snapshot/paths.ts";
export { loadSnapshot, saveSnapshot } from "./snapshot/store.ts";
export { init } from "./snapshot/init.ts";
export { update } from "./snapshot/update.ts";
export { watch } from "./snapshot/watch.ts";

// position, focus, ranking
export { createPosition, serializePosition, parsePosition } from "./core/position.ts";
export { estimateTokens } from "./core/tokens.ts";
export { materialize, positionString, materializeWithReceipt } from "./core/focus.ts";
export { rankPaths, rankScored } from "./core/rank.ts";
export { packContext } from "./core/pack.ts";
export { formatReceipt } from "./core/receipt.ts";
export { sliceSymbol } from "./core/slice.ts";
export { loadHistory, recentFocusPaths, recordFromPosition } from "./core/history.ts";
export { sinceLastPosition, deltaLine } from "./core/delta.ts";
export { detectMany, initMany, updateMany, materializeMulti } from "./core/workspace.ts";

// diff-aware focus
export { materializeDiff } from "./core/diff.ts";
export { gitDiff } from "./adapters/git-diff.ts";
export type { DiffRequest, DiffResult, ChangedFile } from "./core/diff.ts";

// campaigns
export { runCampaign } from "./campaign/run.ts";
export { defaultCascade } from "./campaign/plan.ts";
export { formatCampaignReceipt } from "./campaign/report.ts";

// agent guides (AGENTS.md / llms.txt)
export { writeGuides } from "./agents/write.ts";
export { mergeBlock, BEGIN as GUIDE_BEGIN, END as GUIDE_END } from "./agents/merge.ts";
export type { GuideResult, GuideOptions } from "./agents/write.ts";

// lanes and guarded edits
export { runTask, formatTask } from "./lane/task.ts";
export { classify } from "./lane/classify.ts";
export { LANES } from "./lane/lanes.ts";
export { editSymbol, replaceText } from "./edit/edit.ts";
export { insertAfter, deleteSymbol } from "./edit/insert.ts";
export { withVerify } from "./edit/verify.ts";
export type { TaskResult } from "./lane/task.ts";
export type { EditResult } from "./edit/ack.ts";

// deterministic ops
export { scanRefs, formatRefs } from "./ops/refs.ts";
export { renameSymbol } from "./ops/rename.ts";
export { runCheck } from "./ops/check.ts";
export { runBatch } from "./ops/batch.ts";

// enforcement and proof
export { decide as decideHook } from "./hooks/pretool.ts";
export { mergeHooks, installHooks } from "./hooks/install.ts";
export { PROFILES } from "./profile/table.ts";
export { logCall, readCalls } from "./stats/log.ts";
export { formatStats } from "./stats/report.ts";

// adapters
export { gitDelta, gitLogPaths } from "./adapters/git.ts";

export type { FocusRequest, Materialized } from "./core/focus.ts";
export type { Scored } from "./core/rank.ts";
export type { SliceResult } from "./core/slice.ts";
export type { PhaseDef, CampaignDef, CampaignResult, PhaseResult } from "./campaign/types.ts";
export type {
  Snapshot, Position, DetectResult, InitOptions, SymbolLoc, TreeNode,
} from "./core/types.ts";
export type { Receipt, ReceiptItem } from "./core/receipt.ts";
export type { HistoryEntry } from "./core/history.ts";
export type { GitDelta } from "./adapters/git.ts";
