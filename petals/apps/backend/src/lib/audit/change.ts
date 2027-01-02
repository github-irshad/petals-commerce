/* What a settings change looked like before and after, for the audit trail (EC-340). */

type Setting = boolean | number | null
export type SettingChange = { before: Record<string, Setting>; after: Record<string, Setting> }

const MAX_SETTINGS = 30
const noted = new WeakMap<object, SettingChange>()

/** Every on/off and number in a settings object by its path, e.g. `cod_rules.fee`. Text is left out: it could be personal. */
function settings(value: unknown, path = "", out = new Map<string, boolean | number>()) {
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) out.set(path.slice(0, 120), value)
  else if (value && typeof value === "object" && !(value instanceof Date)) for (const [k, v] of Object.entries(value)) settings(v, path ? `${path}.${k}` : k, out)
  return out
}

/** Only the on/off and number settings that differ, or null. */
export function changedSettings(before: Record<string, unknown>, after: Record<string, unknown>): SettingChange | null {
  const [old, now] = [settings(before), settings(after)]
  const keys = Array.from(new Set([...old.keys(), ...now.keys()])).filter((k) => old.get(k) !== now.get(k)).slice(0, MAX_SETTINGS)
  if (!keys.length) return null
  const pick = (from: typeof old) => Object.fromEntries(keys.map((k) => [k, from.get(k) ?? null]))
  return { before: pick(old), after: pick(now) }
}

/** Called by an admin route once its change is saved: the audit trail then keeps the old and new settings with this request. */
export function noteChange(req: object, before: Record<string, unknown>, after: Record<string, unknown>) {
  const change = changedSettings(before, after)
  if (change) noted.set(req, change)
}

export const notedChange = (req: object): SettingChange | null => noted.get(req) ?? null
