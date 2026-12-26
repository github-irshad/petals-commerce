/* Price changes for the audit trail (#49): pure comparison, no database. */

export type SeenPrice = { price_id: string; slot: string; value: Record<string, unknown> }
export type PriceChange = { action: "price.changed" | "price.added" | "price.removed"; before: Record<string, unknown> | null; after: Record<string, unknown> | null }

type RawPrice = {
  id: string
  amount: unknown
  currency_code: string
  min_quantity?: unknown
  max_quantity?: unknown
  price_list_id?: string | null
  price_rules?: { attribute: string; operator?: string; value: unknown }[] | null
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/** What we remember of one price: its slot (what it is for) and its amount. */
export function seenPrice(p: RawPrice): SeenPrice {
  const rules = (p.price_rules ?? []).map((r) => `${r.attribute} ${r.operator ?? "eq"} ${String(r.value)}`).sort()
  const from = num(p.min_quantity)
  const to = num(p.max_quantity)
  return {
    price_id: p.id,
    slot: [p.currency_code, p.price_list_id ?? "", from ?? "", to ?? "", ...rules].join("|"),
    value: {
      amount: Number(p.amount),
      currency_code: p.currency_code,
      ...(p.price_list_id ? { price_list_id: p.price_list_id } : {}),
      ...(from !== null ? { min_quantity: from } : {}),
      ...(to !== null ? { max_quantity: to } : {}),
      ...(rules.length ? { rules } : {}),
    },
  }
}

export function diffPrices(before: SeenPrice[], now: SeenPrice[]): PriceChange[] {
  // The empty slot marks a set that had no prices left.
  const old = new Map(before.filter((p) => p.slot).map((p) => [p.slot, p.value]))
  const changes: PriceChange[] = []
  for (const p of now) {
    const was = old.get(p.slot)
    old.delete(p.slot)
    if (!was) changes.push({ action: "price.added", before: null, after: p.value })
    else if (Number(was.amount) !== Number(p.value.amount)) changes.push({ action: "price.changed", before: was, after: p.value })
  }
  for (const was of Array.from(old.values())) changes.push({ action: "price.removed", before: was, after: null })
  return changes
}

export type RememberedPrice = SeenPrice & { seen_at: string | Date }

/**
 * What one event may log about its price set, and what to remember after it.
 * `own` are the price ids the event is about (null: all of them, for the
 * daily run). A difference in any other price was made by someone else and
 * is left, still remembered as it was, for the event that owns it. A price
 * taken before the one last seen in its slot (events the wrong way round)
 * is logged without a "before" and isn't remembered.
 */
export function planPrices(seen: RememberedPrice[], now: SeenPrice[], takenAt: Date, own: string[] | null): { changes: PriceChange[]; remember: RememberedPrice[] } {
  const mine = (id: string) => !own || own.includes(id)
  const old = new Map(seen.filter((p) => p.slot).map((p) => [p.slot, p]))
  const changes: PriceChange[] = []
  const remember: RememberedPrice[] = []
  for (const p of now) {
    const was = old.get(p.slot)
    old.delete(p.slot)
    const [change] = diffPrices(was ? [was] : [], [p])
    const late = !!was && new Date(was.seen_at).getTime() > takenAt.getTime()
    // A set seen for the first time is only remembered.
    if (change && seen.length && mine(p.price_id)) changes.push(late ? { ...change, before: null } : change)
    if (was && (late || (change && !mine(p.price_id)))) remember.push(was)
    else if (!change || !seen.length || mine(p.price_id)) remember.push({ ...p, seen_at: takenAt })
  }
  for (const was of Array.from(old.values())) {
    if (mine(was.price_id)) changes.push(...diffPrices([was], []))
    else remember.push(was)
  }
  return { changes, remember }
}
