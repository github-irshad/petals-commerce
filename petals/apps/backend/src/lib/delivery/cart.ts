import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getBrandConfigForSalesChannels } from "../brand-config"
import { codRulesOf, isOnCod } from "../cod"
import { awayUntil, dispatchCalendar, parseDispatchSettings, readyDays, type DispatchSettingsType } from "../dispatch"
import { deliveryRulesFor, pickupPincode, quotePackages, type PackageQuote, type SellerPackageInput } from "./index"

/*
 * The bag's delivery (#40, #88, PRD §5 Delivery): items grouped into one
 * package per seller, each charged by zone and weight; the bag pays the sum.
 * Read only from the cart's own lines and our catalogue, never from
 * anything the shopper sends (ADR-006).
 */

/** What the bag shows for each line: who makes it and whether it can be returned. */
export type PackageLine = { line_item_id: string; brand: string | null; returnable: boolean }

type PackageGroup = { away_until: string | null; settings: DispatchSettingsType | null } & PackageView
type PackageView = { seller_name: string | null; seller_city: string | null; line_item_ids: string[]; lines: PackageLine[] }

/**
 * A seller's package. Without a PIN code it is not priced yet (reason
 * "no_address"); while the seller is on vacation it can't be ordered (#116).
 */
export type CartPackage = PackageView &
  ({ seller_id: string | null; weight_g?: number } & (PackageQuote | { deliverable: false; reason: "no_address" } | { deliverable: false; reason: "seller_away"; back_on: string }))

/**
 * `total` is what Standard delivery charges: the packages' sum, plus the
 * cash on delivery fee (`cod_fee`) while the bag is on COD (#89).
 */
export type CartDeliveryQuote =
  | { deliverable: true; total: number; cod_fee: number; pincode: string; packages: CartPackage[] }
  | { deliverable: false; reason: "no_address" | "empty" | "not_serviced" | "too_heavy" | "seller_away"; total: 0; pincode: string | null; packages: CartPackage[] }

const PIN = /^[1-8]\d{5}$/

type CartRow = {
  sales_channel_id?: string | null
  metadata?: Record<string, unknown> | null
  shipping_address?: { postal_code?: string | null; country_code?: string | null } | null
  items?: ({ id: string; quantity: number; product_id?: string | null; variant_id?: string | null; requires_shipping?: boolean | null } | null)[]
}

type ProductRow = {
  id: string
  product_curation?: { ships_in_days?: number | null; returnable?: boolean | null } | null
  product_brand?: { name?: string | null } | null
  seller?: { id: string; dispatch_settings?: unknown; status?: string | null; vacation_from?: string | null; vacation_until?: string | null; display_name?: string | null; city?: string | null; addresses?: ({ type?: string | null; pincode?: string | null; city?: string | null } | null)[] } | null
  variants?: ({ id: string; weight?: number | null; length?: number | null; width?: number | null; height?: number | null } | null)[]
}

/**
 * `previewPincode` prices a bag that has no delivery address yet (the PIN
 * code the shopper checked on a product page). The cart's own address always
 * wins, so what checkout charges never depends on it.
 *
 * `placed` prices a bag that has already become an order: a vacation that
 * started after the shopper paid must not lose the order its terms.
 */
export async function cartDeliveryQuote(
  container: MedusaContainer,
  cartId: string,
  now = new Date(),
  { previewPincode, placed = false }: { previewPincode?: string | null; placed?: boolean } = {}
): Promise<CartDeliveryQuote> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: ["id", "sales_channel_id", "metadata", "shipping_address.postal_code", "shipping_address.country_code", "items.id", "items.quantity", "items.product_id", "items.variant_id", "items.requires_shipping"],
    filters: { id: cartId },
  })
  const cart = carts[0] as unknown as CartRow | undefined
  const items = (cart?.items ?? []).filter((i): i is NonNullable<typeof i> => !!i && i.requires_shipping !== false)
  const own = cart?.shipping_address?.postal_code?.trim() || null
  const abroad = !!own && (cart?.shipping_address?.country_code ?? "in").toLowerCase() !== "in"
  const preview = !own && previewPincode && PIN.test(previewPincode) ? previewPincode : null
  const pincode = own ?? preview
  if (!items.length) return { deliverable: false, reason: "empty", total: 0, pincode, packages: [] }

  const productIds = [...new Set(items.map((i) => i.product_id).filter((id): id is string => !!id))]
  const { data } = productIds.length
    ? await query.graph({
        entity: "product",
        fields: [
          "id",
          "product_curation.ships_in_days",
          "product_curation.returnable",
          "product_brand.name",
          "seller.id",
          "seller.display_name",
          "seller.city",
          "seller.dispatch_settings",
          "seller.status",
          "seller.vacation_from",
          "seller.vacation_until",
          "seller.addresses.type",
          "seller.addresses.pincode",
          "seller.addresses.city",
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
  const groups = new Map<string, SellerPackageInput & PackageGroup>()
  for (const item of items) {
    const product = item.product_id ? products.get(item.product_id) : undefined
    const seller = product?.seller ?? null
    const key = seller?.id ?? "none"
    const variant = product?.variants?.find((v) => v?.id === item.variant_id) ?? null
    let group = groups.get(key)
    const settings = group ? group.settings : parseDispatchSettings(seller?.dispatch_settings)
    const shipsIn = readyDays(product?.product_curation?.ships_in_days, settings)
    if (!group) {
      const pickupCity = seller?.addresses?.find((a) => a?.type === "pickup")?.city ?? null
      group = { settings, away_until: placed ? null : awayUntil(seller, now), seller_id: seller?.id ?? null, seller_name: seller?.display_name ?? null, seller_city: pickupCity ?? seller?.city ?? null, origin_pincode: pickupPincode(seller?.addresses), ships_in_days: shipsIn, items: [], line_item_ids: [], lines: [] }
      groups.set(key, group)
    }
    group.ships_in_days = Math.max(group.ships_in_days, shipsIn)
    group.items.push({ quantity: Number(item.quantity), weight: variant?.weight, length: variant?.length, width: variant?.width, height: variant?.height })
    group.line_item_ids.push(item.id)
    group.lines.push({ line_item_id: item.id, brand: product?.product_brand?.name ?? null, returnable: product?.product_curation?.returnable !== false })
  }

  const list = [...groups.values()]
  const shown = (g: PackageGroup): PackageView => ({ seller_name: g.seller_name, seller_city: g.seller_city, line_item_ids: g.line_item_ids, lines: g.lines })
  const away = (g: PackageGroup & { seller_id: string | null }): CartPackage | null =>
    g.away_until ? { seller_id: g.seller_id, ...shown(g), deliverable: false, reason: "seller_away", back_on: g.away_until } : null
  const anyAway = list.some((g) => g.away_until)
  if (!pincode || abroad) {
    const packages: CartPackage[] = list.map((g) => away(g) ?? { seller_id: g.seller_id, ...shown(g), deliverable: false, reason: "no_address" })
    return { deliverable: false, reason: anyAway ? "seller_away" : "no_address", total: 0, pincode, packages }
  }

  const { rules, dispatch } = await deliveryRulesFor(container, cart?.sales_channel_id ? [cart.sales_channel_id] : [])
  for (const g of list) g.calendar = dispatchCalendar(g.settings, dispatch)
  const result = await quotePackages(rules, pincode, list, now)
  const packages: CartPackage[] = result.packages.map((q, i) => away(list[i]) ?? { ...q, ...shown(list[i]) })
  if (anyAway) return { deliverable: false, reason: "seller_away", total: 0, pincode, packages }
  if (result.deliverable) {
    // Cash on delivery fee (#89), charged inside the delivery price while the bag is on COD (set by our server only).
    let codFee = 0
    if (isOnCod(cart?.metadata)) {
      const brand = await getBrandConfigForSalesChannels(container, cart?.sales_channel_id ? [cart.sales_channel_id] : [], ["id", "cod_rules"])
      codFee = codRulesOf(brand?.cod_rules).fee
    }
    return { deliverable: true, total: Math.round((result.total + codFee) * 100) / 100, cod_fee: codFee, pincode, packages }
  }
  const failed = result.packages.find((p) => !p.deliverable) as { reason: "not_serviced" | "too_heavy" } | undefined
  return { deliverable: false, reason: failed?.reason ?? "not_serviced", total: 0, pincode, packages }
}
