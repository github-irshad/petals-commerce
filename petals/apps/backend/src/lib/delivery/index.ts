import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { getBrandConfigForSalesChannels } from "../brand-config"
import { arrivalWindow } from "./dates"
import { deliveryProviderFor, packageWeight, type PackageItem } from "./provider"
import { parseShippingRules, Pincode, type ShippingRulesType, type Zone } from "./rules"

export { DEFAULT_SHIPPING_RULES, Pincode, ShippingRules, parseShippingRules } from "./rules"

export const DeliveryCheckQuery = z.object({ pincode: Pincode }).strict()

/** Days a seller takes to dispatch when the product has no curation row. */
export const DEFAULT_SHIPS_IN_DAYS = 3

export type SellerPackageInput = {
  seller_id: string | null
  /** The seller's pickup PIN code; null falls back to the brand's. */
  origin_pincode: string | null
  ships_in_days: number
  items: PackageItem[]
}

export type PackageQuote = {
  seller_id: string | null
  weight_g: number
} & (
  | { deliverable: true; zone: Zone; amount: number; chargeable_weight_g: number; arrives_from: string; arrives_to: string }
  | { deliverable: false; reason: "not_serviced" | "too_heavy" }
)

/** The brand's delivery rules, read from the request's sales channels (never a hard-coded brand). */
export async function deliveryRulesFor(container: MedusaContainer, salesChannelIds: string[]): Promise<ShippingRulesType> {
  const brand = await getBrandConfigForSalesChannels(container, salesChannelIds, ["id", "shipping_rules"])
  const { rules, usedDefaults } = parseShippingRules(brand?.shipping_rules)
  if (usedDefaults && brand?.shipping_rules) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Brand ${brand.id} has delivery rules that don't parse; using the defaults.`)
  }
  return rules
}

/** One quote per seller package; the bag's delivery charge is their sum (PRD §5 Delivery). */
export async function quotePackages(rules: ShippingRulesType, toPincode: string, packages: SellerPackageInput[], now = new Date()) {
  const provider = deliveryProviderFor(rules)
  const quotes: PackageQuote[] = []
  for (const p of packages) {
    const weight_g = packageWeight(p.items, rules)
    const q = await provider.quote({ from_pincode: p.origin_pincode ?? rules.fallback_origin_pincode, to_pincode: toPincode, weight_g })
    if (!q.deliverable) {
      quotes.push({ seller_id: p.seller_id, weight_g, deliverable: false, reason: q.reason })
      continue
    }
    const window = arrivalWindow(p.ships_in_days, q.transit_days_min, q.transit_days_max, now)
    quotes.push({ seller_id: p.seller_id, weight_g, deliverable: true, zone: q.zone, amount: q.amount, chargeable_weight_g: q.chargeable_weight_g, ...window })
  }
  const deliverable = quotes.length > 0 && quotes.every((q) => q.deliverable)
  const total = quotes.reduce((sum, q) => sum + (q.deliverable ? q.amount : 0), 0)
  return { deliverable, total, packages: quotes }
}

type SellerAddressRow = { type?: string | null; pincode?: string | null } | null
export const pickupPincode = (addresses: SellerAddressRow[] | null | undefined) => addresses?.find((a) => a?.type === "pickup")?.pincode ?? null

/**
 * "Check delivery" on the product page (#87, #150): can one of this product
 * reach the PIN code, and between which dates. Uses the heaviest variant,
 * so the answer holds whatever size the shopper picks.
 */
export async function productDelivery(container: MedusaContainer, salesChannelIds: string[], productId: string, pincode: string, now = new Date()) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: [
      "id",
      "sales_channels.id",
      "product_curation.ships_in_days",
      "seller.id",
      "seller.addresses.type",
      "seller.addresses.pincode",
      "variants.weight",
      "variants.length",
      "variants.width",
      "variants.height",
    ],
    filters: { id: productId, status: "published" },
  })
  const product = data[0] as unknown as
    | {
        sales_channels?: ({ id: string } | null)[]
        product_curation?: { ships_in_days?: number | null } | null
        seller?: { id: string; addresses?: SellerAddressRow[] } | null
        variants?: ({ weight?: number | null; length?: number | null; width?: number | null; height?: number | null } | null)[]
      }
    | undefined
  if (!product?.sales_channels?.some((sc) => sc && salesChannelIds.includes(sc.id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  const rules = await deliveryRulesFor(container, salesChannelIds)
  const variants = (product.variants ?? []).filter((v): v is NonNullable<typeof v> => !!v)
  const heaviest = variants
    .map((v) => ({ ...v, quantity: 1 }))
    .sort((a, b) => packageWeight([b], rules) - packageWeight([a], rules))[0] ?? { quantity: 1 }
  const result = await quotePackages(
    rules,
    pincode,
    [
      {
        seller_id: product.seller?.id ?? null,
        origin_pincode: pickupPincode(product.seller?.addresses),
        ships_in_days: product.product_curation?.ships_in_days ?? DEFAULT_SHIPS_IN_DAYS,
        items: [heaviest],
      },
    ],
    now
  )
  const pkg = result.packages[0]
  return pkg.deliverable
    ? { pincode, deliverable: true as const, arrives_from: pkg.arrives_from, arrives_to: pkg.arrives_to }
    : { pincode, deliverable: false as const, reason: pkg.reason }
}
