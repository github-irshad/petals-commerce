import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { DEFAULT_SHIPS_IN_DAYS, deliveryRulesFor, pickupPincode, quotePackages, type PackageQuote, type SellerPackageInput } from "./index"

/*
 * The bag's delivery (#40, #88, PRD §5 Delivery): items grouped into one
 * package per seller, each charged by zone and weight; the bag pays the sum.
 * Read only from the cart's own lines and our catalogue, never from
 * anything the shopper sends (ADR-006).
 */

export type CartPackage = PackageQuote & { seller_name: string | null; line_item_ids: string[] }

export type CartDeliveryQuote =
  | { deliverable: true; total: number; pincode: string; packages: CartPackage[] }
  | { deliverable: false; reason: "no_address" | "empty" | "not_serviced" | "too_heavy"; total: 0; pincode: string | null; packages: CartPackage[] }

type CartRow = {
  sales_channel_id?: string | null
  shipping_address?: { postal_code?: string | null; country_code?: string | null } | null
  items?: ({ id: string; quantity: number; product_id?: string | null; variant_id?: string | null; requires_shipping?: boolean | null } | null)[]
}

type ProductRow = {
  id: string
  product_curation?: { ships_in_days?: number | null } | null
  seller?: { id: string; display_name?: string | null; addresses?: ({ type?: string | null; pincode?: string | null } | null)[] } | null
  variants?: ({ id: string; weight?: number | null; length?: number | null; width?: number | null; height?: number | null } | null)[]
}

export async function cartDeliveryQuote(container: MedusaContainer, cartId: string, now = new Date()): Promise<CartDeliveryQuote> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "sales_channel_id", "shipping_address.postal_code", "shipping_address.country_code", "items.id", "items.quantity", "items.product_id", "items.variant_id", "items.requires_shipping"],
    filters: { id: cartId },
  })
  const cart = carts[0] as unknown as CartRow | undefined
  const items = (cart?.items ?? []).filter((i): i is NonNullable<typeof i> => !!i && i.requires_shipping !== false)
  const pincode = cart?.shipping_address?.postal_code?.trim() ?? null
  if (!items.length) return { deliverable: false, reason: "empty", total: 0, pincode, packages: [] }
  if (!pincode || (cart?.shipping_address?.country_code ?? "in").toLowerCase() !== "in") {
    return { deliverable: false, reason: "no_address", total: 0, pincode, packages: [] }
  }

  const productIds = [...new Set(items.map((i) => i.product_id).filter((id): id is string => !!id))]
  const { data } = productIds.length
    ? await query.graph({
        entity: "product",
        fields: [
          "id",
          "product_curation.ships_in_days",
          "seller.id",
          "seller.display_name",
          "seller.addresses.type",
          "seller.addresses.pincode",
          "variants.id",
          "variants.weight",
          "variants.length",
          "variants.width",
          "variants.height",
        ],
        filters: { id: productIds },
      })
    : { data: [] }
  const products = new Map((data as unknown as ProductRow[]).map((p) => [p.id, p]))

  // One package per seller; ships when the slowest item in it is ready.
  const groups = new Map<string, SellerPackageInput & { seller_name: string | null; line_item_ids: string[] }>()
  for (const item of items) {
    const product = item.product_id ? products.get(item.product_id) : undefined
    const seller = product?.seller ?? null
    const key = seller?.id ?? "none"
    const variant = product?.variants?.find((v) => v?.id === item.variant_id) ?? null
    const shipsIn = product?.product_curation?.ships_in_days ?? DEFAULT_SHIPS_IN_DAYS
    let group = groups.get(key)
    if (!group) {
      group = { seller_id: seller?.id ?? null, seller_name: seller?.display_name ?? null, origin_pincode: pickupPincode(seller?.addresses), ships_in_days: shipsIn, items: [], line_item_ids: [] }
      groups.set(key, group)
    }
    group.ships_in_days = Math.max(group.ships_in_days, shipsIn)
    group.items.push({ quantity: Number(item.quantity), weight: variant?.weight, length: variant?.length, width: variant?.width, height: variant?.height })
    group.line_item_ids.push(item.id)
  }

  const rules = await deliveryRulesFor(container, cart?.sales_channel_id ? [cart.sales_channel_id] : [])
  const list = [...groups.values()]
  const result = await quotePackages(rules, pincode, list, now)
  const packages: CartPackage[] = result.packages.map((q, i) => ({ ...q, seller_name: list[i].seller_name, line_item_ids: list[i].line_item_ids }))
  if (result.deliverable) return { deliverable: true, total: result.total, pincode, packages }
  const failed = result.packages.find((p) => !p.deliverable) as { reason: "not_serviced" | "too_heavy" } | undefined
  return { deliverable: false, reason: failed?.reason ?? "not_serviced", total: 0, pincode, packages }
}
