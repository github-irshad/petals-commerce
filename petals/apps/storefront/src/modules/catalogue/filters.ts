/*
 * Shop filters (board #145): read from and written to the URL, so a filtered
 * page can be shared. Shared filters always show (price, highlights, brand);
 * the category's own filters come from GET /store/v1/product-categories/:id/filters.
 */
export type FilterOption = { value: string; label: string }
export type FilterGroup = { key: string; title: string; options: FilterOption[]; hint?: string }

export const PRICE_RANGES: { value: string; label: string; min?: number; max?: number }[] = [
  { value: "u1000", label: "Under ₹1,000", max: 999 },
  { value: "1000-2500", label: "₹1,000 – ₹2,500", min: 1000, max: 2500 },
  { value: "2500-5000", label: "₹2,500 – ₹5,000", min: 2500, max: 5000 },
  { value: "o5000", label: "Over ₹5,000", min: 5001 },
]

type SP = Record<string, string | string[] | undefined>
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter((x) => typeof x === "string" && x.length > 0 && x.length <= 80)

/** What's selected, by URL key: "brand", "price", "mikes_pick", "on_sale", "attr[size]"… */
export function selected(sp: SP): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(sp)) {
    if (k === "brand" || k === "price" || k === "mikes_pick" || k === "on_sale" || /^attr\[[a-z][a-z0-9_]{0,39}\]$/.test(k)) {
      const vals = many(v)
      if (vals.length) out[k] = Array.from(new Set(vals)).slice(0, 20)
    }
  }
  return out
}

/** The selection as GET /store/v1/products query parameters. */
export function toApiParams(sel: Record<string, string[]>, allowedAttrs: Set<string>) {
  const params: Record<string, unknown> = {}
  if (sel.brand?.length) params.brand = sel.brand.filter((b) => /^[a-z0-9-]{1,80}$/.test(b))
  if (sel.mikes_pick?.includes("true")) params.mikes_pick = "true"
  if (sel.on_sale?.includes("true")) params.on_sale = "true"
  // One price range at a time (the latest picked wins).
  const range = PRICE_RANGES.find((r) => r.value === sel.price?.[sel.price.length - 1])
  if (range?.min !== undefined) params.min_price = range.min
  if (range?.max !== undefined) params.max_price = range.max
  const attr: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(sel)) {
    const code = k.match(/^attr\[(.+)\]$/)?.[1]
    if (code && allowedAttrs.has(code)) attr[code] = v
  }
  if (Object.keys(attr).length) params.attr = attr
  return params
}

export const activeCount = (sel: Record<string, string[]>) => Object.values(sel).reduce((n, v) => n + v.length, 0)
