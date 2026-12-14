import "server-only"
import { listCategoryFilters, listShopBrands } from "@lib/data/shop"
import { activeCount, PRICE_RANGES, selected, toApiParams, type FilterGroup } from "./filters"

type SP = Record<string, string | string[] | undefined>

/**
 * Filter groups for a listing (#145): shared ones always (price, highlights,
 * brand when any), then the category's own (select / multi-select / boolean
 * attributes marked filterable in its set). Returns the API parameters for
 * the current selection, the chips and what Load more must keep.
 */
export async function buildFilters(sp: SP, categoryId?: string, opts: { categories?: { value: string; label: string }[] } = {}) {
  const [categoryFilters, brands] = await Promise.all([categoryId ? listCategoryFilters(categoryId) : Promise.resolve([]), listShopBrands(categoryId)])
  const groups: FilterGroup[] = [
    { key: "price", title: "Price", options: PRICE_RANGES.map((r) => ({ value: r.value, label: r.label })) },
    {
      key: "highlights",
      title: "Highlights",
      options: [
        { value: "mikes_pick", label: "Mike's picks" },
        { value: "on_sale", label: "On sale" },
      ],
    },
  ]
  // Search (#146): pick a category first; its own filters then appear.
  if (opts.categories?.length) groups.unshift({ key: "category", title: "Category", options: opts.categories })
  if (brands.length) groups.push({ key: "brand", title: "Brand", options: brands.slice(0, 30).map((b) => ({ value: b.handle, label: b.name })) })
  const attrGroups: FilterGroup[] = categoryFilters
    .filter((f) => (f.type === "select" || f.type === "multi_select") && f.options?.length)
    .map((f) => ({ key: `attr[${f.code}]`, title: f.label, options: f.options!.map((o) => ({ value: o, label: o })) }))
  for (const f of categoryFilters.filter((x) => x.type === "boolean")) attrGroups.push({ key: `attr[${f.code}]`, title: f.label, options: [{ value: "true", label: "Yes" }] })
  groups.push(...attrGroups)

  // "highlights" is a UI group; in the URL each highlight is its own key.
  const sel = selected(sp)
  const highlights = [...(sel.mikes_pick?.includes("true") ? ["mikes_pick"] : []), ...(sel.on_sale?.includes("true") ? ["on_sale"] : [])]
  const allowed = new Set(categoryFilters.map((f) => f.code))
  const api = toApiParams(sel, allowed)

  const labelOf = (key: string, value: string) => groups.find((g) => g.key === key)?.options.find((o) => o.value === value)?.label ?? value
  const chips = [
    ...highlights.map((h) => ({ key: h, value: "true", label: labelOf("highlights", h) })),
    ...(typeof sp.category === "string" && opts.categories?.some((c) => c.value === sp.category)
      ? [{ key: "category", value: sp.category, label: labelOf("category", sp.category) }]
      : []),
    ...Object.entries(sel)
      .filter(([k]) => k !== "mikes_pick" && k !== "on_sale" && (!k.startsWith("attr[") || allowed.has(k.slice(5, -1))))
      .flatMap(([k, vals]) => vals.map((v) => ({ key: k, value: v, label: labelOf(k, v) }))),
  ]
  // Keep filters (not sort/page) for Load more.
  const query: Record<string, string[]> = Object.fromEntries(Object.entries(sel))
  if (typeof sp.category === "string" && opts.categories?.some((c) => c.value === sp.category)) query.category = [sp.category]
  const active = activeCount(sel) + (query.category ? 1 : 0)
  return { groups, chips, active, api, query, highlights }
}
