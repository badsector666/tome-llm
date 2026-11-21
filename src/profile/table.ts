/** Host settings per profile. ONE table: if a host renames a key, fix it here. Verified against code.claude.com/docs (settings, env-vars) on 2026-11-08. */

export type Effort = "low" | "medium" | "high";
export type Profile = { effort: Effort; thinkingTokens: number; maxOutputTokens: number; tiers: Record<string, string> };

export const PROFILES: Record<string, Profile> = {
  low: { effort: "low", thinkingTokens: 0, maxOutputTokens: 4000, tiers: { lookup: "small", edit: "small", rename: "small", test: "small", debug: "small", review: "small" } },
  mid: { effort: "medium", thinkingTokens: 4000, maxOutputTokens: 8000, tiers: { lookup: "small", edit: "small", rename: "small", test: "small", debug: "mid", review: "mid" } },
  high: { effort: "high", thinkingTokens: 16000, maxOutputTokens: 16000, tiers: { lookup: "small", edit: "mid", rename: "small", test: "mid", debug: "large", review: "large" } },
};

/** Claude Code settings.json keys. `effortLevel` is the real thinking lever on current models (they cannot turn thinking off); `maxEffortLevel` caps /effort and --effort too. MAX_THINKING_TOKENS only applies to models with a fixed thinking budget. */
export const claudeCodeSettings = (p: Profile) => ({
  effortLevel: p.effort,
  maxEffortLevel: p.effort,
  env: { MAX_THINKING_TOKENS: String(p.thinkingTokens), CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(p.maxOutputTokens) },
});
/** Messages API fields for models with a fixed thinking budget (omitted when the budget is below the 1024 minimum). */
export const apiParams = (p: Profile) => ({ max_tokens: p.maxOutputTokens, ...(p.thinkingTokens >= 1024 ? { thinking: { type: "enabled", budget_tokens: p.thinkingTokens } } : {}) });
