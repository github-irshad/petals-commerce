import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN } from "@medusajs/framework/utils"
import type { GstOrigins, OriginShare } from "../modules/gst-tax/gst"

/*
 * GST supply origin per seller (#196). The supplier is the seller, so CGST +
 * SGST vs IGST depends on the seller's state, not the marketplace's. A seller's
 * state is the one its GSTIN is registered in (checked at sign-up).
 */

export type OriginItem = { id: string; product_id?: string | null; unit_price?: unknown; quantity?: unknown }
export type SellerState = { seller_id: string | null; state: string | null }

type ProductRow = {
  id: string
  seller?: { id: string; state?: string | null; addresses?: ({ type?: string | null; state?: string | null } | null)[] } | null
}

/** product id → its seller and that seller's state, in one query. */
export async function sellerStatesForProducts(
  container: MedusaContainer,
  productIds: (string | null | undefined)[]
): Promise<Map<string, SellerState>> {
  const ids = [...new Set(productIds.filter((id): id is string => !!id))]
  if (!ids.length) return new Map()
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "seller.id", "seller.state", "seller.addresses.type", "seller.addresses.state"],
    filters: { id: ids },
  })
  return new Map(
    (data as unknown as ProductRow[]).map((p) => {
      const registered = p.seller?.addresses?.find((a) => a?.type === "registered")?.state ?? null
      return [p.id, { seller_id: p.seller?.id ?? null, state: p.seller?.state ?? registered }]
    })
  )
}

/**
 * Origins for the GST provider. Each item takes its seller's state. A delivery
 * charge covers one package per seller (all the bag's items), so it is shared
 * out by each package's charge when we have it, else by the value of each
 * seller's items. `taxed` are the lines being taxed now (default: all items).
 */
export function gstOrigins(
  items: OriginItem[],
  shippingMethods: { id: string }[],
  states: Map<string, SellerState>,
  packageCharges?: Map<string, number>,
  taxed: OriginItem[] = items
): GstOrigins {
  const origins: GstOrigins = { items: {}, shipping: {} }
  const stateOf = (item: OriginItem) => (item.product_id ? states.get(item.product_id)?.state ?? null : null)
  for (const item of taxed) origins.items[item.id] = stateOf(item)
  const bySeller = new Map<string, { state: string | null; value: number }>()
  for (const item of items) {
    const s = item.product_id ? states.get(item.product_id) : undefined
    const key = s?.seller_id ?? "none"
    const value = MathBN.convert((item.unit_price ?? 0) as number).toNumber() * (Number(item.quantity) || 0)
    const entry = bySeller.get(key) ?? { state: s?.state ?? null, value: 0 }
    entry.value += value
    bySeller.set(key, entry)
  }
  const byCharge = packageCharges && [...bySeller.keys()].some((seller) => (packageCharges.get(seller) ?? 0) > 0)
  const shares: OriginShare[] = [...bySeller.entries()].map(([seller, { state, value }]) => ({
    origin: state,
    weight: byCharge ? packageCharges!.get(seller) ?? 0 : value,
  }))
  for (const method of shippingMethods) origins.shipping[method.id] = shares
  return origins
}
