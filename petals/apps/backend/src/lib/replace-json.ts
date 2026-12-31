type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype

/**
 * The value to pass to a module's update so a JSON column ends up exactly as
 * `next`. Medusa merges JSON objects into the stored ones, so a key that was
 * left out would keep its old value; here it is sent as undefined, which
 * removes it when the column is written.
 */
export function replaceJson<T>(stored: unknown, next: T): T {
  if (!isObject(stored) || !isObject(next)) return next
  const out: Json = {}
  for (const key of Object.keys(stored)) out[key] = undefined
  for (const [key, value] of Object.entries(next)) out[key] = replaceJson(stored[key], value)
  return out as T
}
