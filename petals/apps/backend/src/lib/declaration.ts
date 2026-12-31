import { BASE_PRICE_FIELDS, isBasePrice } from "./listing"
/**
 * Legal Metrology completeness rules (board #29). A product can't go for
 * review or go live until these are all present (docs/PRD.md §5).
 */
export const NET_QUANTITY_UNITS = ["g", "kg", "ml", "l", "piece", "pair", "set", "m", "cm"] as const

type Party = { name?: string; address?: string } | null | undefined

export type Declaration = {
  generic_name?: string | null
  manufacturer?: Party
  packer?: Party
  importer?: Party
  country_of_origin?: string | null
  net_quantity?: { value?: number; unit?: string } | null
  mrp?: Record<string, number> | null
  consumer_care?: { name?: string; phone?: string; email?: string; address?: string } | null
  manufactured_on?: string | null
  dimensions?: string | null
  warranty?: string | null
}

export type VariantPrice = { id: string; title?: string; price: number | null }

const filled = (p: Party) => !!p?.name?.trim() && !!p?.address?.trim()

/** What is missing or wrong, in words for the seller. Empty when complete. */
export function declarationProblems(d: Declaration | null | undefined, variants: VariantPrice[]): string[] {
  const out: string[] = []
  if (!d) return ["Add the product's legal details (generic name, manufacturer, country of origin, net quantity, MRP, customer care)."]
  if (!d.generic_name?.trim()) out.push("Add the common or generic name.")
  if (!filled(d.manufacturer) && !filled(d.packer)) out.push("Add the manufacturer's or packer's name and address.")
  if (!d.country_of_origin) out.push("Add the country of origin.")
  else if (d.country_of_origin !== "IN" && !filled(d.importer)) out.push("Add the importer's name and address (the product is made outside India).")
  if (!d.net_quantity?.value || !d.net_quantity?.unit) out.push("Add the net quantity.")
  const c = d.consumer_care
  if (!c?.name?.trim() || !c?.phone?.trim() || !c?.email?.trim() || !c?.address?.trim()) out.push("Add customer care name, phone, email and address.")
  for (const v of variants) {
    const mrp = d.mrp?.[v.id]
    const label = v.title ? `"${v.title}"` : "every variant"
    if (!mrp) out.push(`Add the MRP for ${label}.`)
    else if (v.price !== null && v.price > mrp) out.push(`The selling price of ${label} is above its MRP.`)
  }
  return out
}

type Container = { resolve: (k: string) => any }

/** The product's declaration and its variants' ₹ prices, for the checks above. */
export async function loadDeclarationState(container: Container, productId: string) {
  const { data } = await container.resolve("query").graph({
    entity: "product",
    fields: ["id", "product_declaration.*", "variants.id", "variants.title", ...BASE_PRICE_FIELDS],
    filters: { id: productId },
  })
  const p = data[0]
  const variants: VariantPrice[] = (p?.variants ?? []).map((v: any) => ({
    id: v.id,
    title: v.title,
    price: (v.prices ?? []).find((pr: any) => isBasePrice(pr) && pr.currency_code === "inr")?.amount ?? null,
  }))
  return { declaration: (p?.product_declaration ?? null) as (Declaration & { id: string }) | null, variants }
}
