/** Types for multi-phase orchestration. */

import type { Materialized } from "../core/focus.ts";
import type { Receipt } from "../core/receipt.ts";
import type { Position } from "../core/types.ts";

export type PhaseDef = {
  id: string;
  goal: string;
  budget: number;
  query?: string;
  paths?: string[];
  expose?: string[];
  silent?: boolean;
  bodies?: boolean; // deliver bodies of the best-matching symbols instead of skeletons
};

export type CampaignDef = {
  id: string;
  purpose: string;
  phases: PhaseDef[];
  totalBudget?: number;
  fullSkeleton?: boolean; // append complete skeletons of the selected files, not query-trimmed ones
};

export type PhaseResult = {
  id: string;
  goal: string;
  mat: Materialized;
  exposed: string[];
  silent: boolean;
};

export type CampaignResult = {
  id: string;
  purpose: string;
  phases: PhaseResult[];
  context: string;
  usedTokens: number;
  position: Position;
  receipts: Receipt[];
};
