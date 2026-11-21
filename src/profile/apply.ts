/** `tome profile`: print or write the settings for a profile. Writing merges effortLevel, maxEffortLevel and env keys into the chosen settings file and touches nothing else. */

import { PROFILES, apiParams, claudeCodeSettings } from "./table.ts";
import { readSettings, settingsPath } from "../hooks/install.ts";
import { writeAtomic } from "../snapshot/fsutil.ts";
import type { Scope } from "../hooks/install.ts";

export function profileText(name: string): string | null {
  const p = PROFILES[name];
  if (!p) return null;
  return JSON.stringify({ profile: name, claudeCodeSettings: claudeCodeSettings(p), apiParams: apiParams(p), modelTierPerLane: p.tiers }, null, 2);
}

export function writeProfile(root: string, name: string, scope: Scope = "local"): string | null {
  const p = PROFILES[name];
  if (!p) return null;
  const file = settingsPath(root, scope), s = readSettings(file), c = claudeCodeSettings(p);
  writeAtomic(file, JSON.stringify({ ...s, effortLevel: c.effortLevel, maxEffortLevel: c.maxEffortLevel, env: { ...(s.env ?? {}), ...c.env } }, null, 2) + "\n");
  return `profile ${name}: wrote effortLevel, maxEffortLevel, ${Object.keys(c.env).join(", ")} to ${file}`;
}
