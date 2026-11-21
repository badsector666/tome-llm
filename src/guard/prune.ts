/** Apply and undo a tool deny list in a host settings object. Only entries we added are ever removed. Pure. */

const denyOf = (s: Record<string, any>): string[] => (Array.isArray(s?.permissions?.deny) ? s.permissions.deny.filter((x: unknown) => typeof x === "string") : []);

/** Add `tools` to permissions.deny. `added` lists only those that were not already denied (so restore never undoes the user's own rules). */
export function applyDeny(settings: Record<string, any>, tools: string[]): { settings: Record<string, any>; added: string[] } {
  const have = new Set(denyOf(settings));
  const added = tools.filter((t) => !have.has(t));
  if (!added.length) return { settings, added };
  return { settings: { ...settings, permissions: { ...(settings.permissions ?? {}), deny: [...denyOf(settings), ...added] } }, added };
}

export function restoreDeny(settings: Record<string, any>, tools: string[]): Record<string, any> {
  if (!tools.length || !settings.permissions) return settings;
  const deny = denyOf(settings).filter((t) => !tools.includes(t));
  const permissions = { ...settings.permissions, deny };
  if (!deny.length) delete (permissions as any).deny;
  const out = { ...settings, permissions };
  if (!Object.keys(permissions).length) delete (out as any).permissions;
  return out;
}
