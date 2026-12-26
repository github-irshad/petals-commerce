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
