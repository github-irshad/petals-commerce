import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { getBrandConfigForSalesChannels } from "./brand-config"
import { parseShippingRules } from "./delivery/rules"
import { takesCod } from "./delivery/zones"
import { openCodOrders } from "./order-care/open-cod"
import { owedCharges, owedText, refusalChargeOf } from "./order-care/refusals"
import { returnRisk } from "./order-care/risk"

/*
 * Cash on delivery (#89, PRD §5 "Cash on delivery", lifecycles §5).
 *
 * COD is offered only when ALL of these hold; otherwise the payment step
 * shows "Not available for this order" with the reasons:
 * - the brand offers it (brand_config.cod_enabled);
 * - the shopper is signed in and not blocked from COD (customer metadata
 *   `cod_blocked`, set in admin) and whose return-abuse risk isn't high
 *   (#45, src/lib/order-care/risk.ts);
 * - they have fewer unfinished cash on delivery orders than the brand's limit
 *   (`max_open_orders`, 1 to start; src/lib/order-care/open-cod.ts);
 * - they owe no courier cost of an order they refused (#271): that is paid
 *   online with this order, then cash on delivery is back;
 * - every item allows it: product metadata `cod_allowed`, each of its
 *   categories' metadata `cod_allowed`, and its seller's `cod_allowed`
 *   (all allowed unless set to false in admin);
 * - the bag total WITH the COD fee is within the brand's limit;
 * - delivery is chosen and every package can be delivered;
 * - the PIN code takes it: not on the brand's cash on delivery blocklist
 *   (shipping_rules.cod_blocked_*, #117).
 *
 * The fee (decided 22 Dec 2026) is charged inside the Standard delivery
 * price while the bag is on COD, so the order split shares it across seller
 * orders like the delivery charge (ADR-007); order terms keep each seller
 * order's share apart as `cod_fee`. The bag is "on COD" only through
 * `cart.metadata.sbm_payment = "cod"`, which only our server can write
 * (shoppers can't save `sbm_*` keys on a bag).
 */

export const COD_PROVIDER_ID = "pp_cod_cod"
export const PAYMENT_CHOICE_KEY = "sbm_payment"

/** Brand COD settings, editable in admin (Settings → Brands). Start values decided 22 Dec 2026. */
export const CodRules = z
  .object({
    // ₹, GST included like the delivery charge
    fee: z.number().min(0).max(1000),
    // ₹, bag total including the fee
    max_order_total: z.number().int().min(0).max(1_000_000),
    // Unfinished COD orders a shopper can have at once; 0 is no limit. Settings saved before it existed get 1.
    max_open_orders: z.number().int().min(0).max(20).default(1),
  })
  .strict()
export type CodRulesType = z.infer<typeof CodRules>
export const DEFAULT_COD_RULES: CodRulesType = { fee: 49, max_order_total: 5000, max_open_orders: 1 }

export function codRulesOf(raw: unknown): CodRulesType {
  const parsed = CodRules.safeParse(raw)
  return parsed.success ? parsed.data : DEFAULT_COD_RULES
}

/** The bag is on COD (set by our server only). */
export const isOnCod = (metadata: Record<string, unknown> | null | undefined) => metadata?.[PAYMENT_CHOICE_KEY] === "cod"

/** Admin sets metadata through Medusa's metadata editor, which stores text: "false" counts as false. */
const isFalse = (v: unknown) => v === false || (typeof v === "string" && v.trim().toLowerCase() === "false")
const isTrue = (v: unknown) => v === true || (typeof v === "string" && v.trim().toLowerCase() === "true")

export type CodReason = { code: "not_offered" | "signed_out" | "account" | "refusal_charge" | "open_order" | "items" | "over_limit" | "no_delivery" | "pincode"; message: string }
export type CodEligibility = {
  available: boolean
  /** The bag is on COD now. */
  selected: boolean
  fee: number
  max_order_total: number
  /** What the shopper pays with COD. */
  total_with_fee: number
  reasons: CodReason[]
  /** Items that don't allow COD. */
  blocking_items: { line_item_id: string; title: string }[]
}

type CartRow = {
  id: string
  customer_id?: string | null
  sales_channel_id?: string | null
  total?: unknown
  metadata?: Record<string, unknown> | null
  shipping_methods?: ({ id: string } | null)[]
  shipping_address?: { postal_code?: string | null } | null
  items?: ({ id: string; title?: string | null; product_title?: string | null; product_id?: string | null; metadata?: Record<string, unknown> | null } | null)[]
}
type ProductRow = {
  id: string
  metadata?: Record<string, unknown> | null
  categories?: ({ metadata?: Record<string, unknown> | null } | null)[]
  seller?: { cod_allowed?: boolean | null } | null
}

/** The signed-in shopper's own open bag in the key's sales channels, else 404 (never someone else's). */
export async function ownOpenCart(container: MedusaContainer, cartId: string, customerId: string | null, channelIds: string[]) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "sales_channel_id", "completed_at", "metadata"],
    filters: { id: cartId },
  })
  const cart = data[0] as { id: string; customer_id?: string | null; sales_channel_id?: string | null; completed_at?: unknown; metadata?: Record<string, unknown> | null } | undefined
  if (!customerId || !cart || cart.completed_at || !cart.sales_channel_id || !channelIds.includes(cart.sales_channel_id) || cart.customer_id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bag not found.")
  }
  return cart
}

/** POST /store/v1/carts/:id/payment-method body. */
export const ChoosePaymentMethod = z.object({ method: z.enum(["cod", "online"]) }).strict()
/** POST /admin/v1/sellers/:id/cod body. */
export const AdminSellerCod = z.object({ cod_allowed: z.boolean() }).strict()

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/** Whether this bag can be paid with cash on delivery, and why not. */
export async function codEligibility(container: MedusaContainer, cartId: string, deliverable: boolean): Promise<CodEligibility> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "customer_id", "sales_channel_id", "total", "metadata", "shipping_methods.id", "shipping_address.postal_code", "items.id", "items.title", "items.product_title", "items.product_id", "items.metadata"],
    filters: { id: cartId },
  })
  const cart = data[0] as unknown as CartRow
  const brand = await getBrandConfigForSalesChannels(container, cart.sales_channel_id ? [cart.sales_channel_id] : [], ["id", "cod_enabled", "cod_rules", "shipping_rules"])
  const rules = codRulesOf((brand as { cod_rules?: unknown } | null)?.cod_rules)
  const selected = isOnCod(cart.metadata)
  const total = Number(cart.total ?? 0)
  // The delivery price already includes the fee while the bag is on COD.
  const totalWithFee = Math.round((selected ? total : total + rules.fee) * 100) / 100
  const reasons: CodReason[] = []

  if (!brand?.cod_enabled) reasons.push({ code: "not_offered", message: "Cash on delivery isn't offered yet. Please pay online." })
  if (!cart.customer_id) {
    reasons.push({ code: "signed_out", message: "Sign in to pay with cash on delivery." })
  } else {
    const owed = await owedCharges(container, cart.customer_id)
    const { data: customers } = await query.graph({ entity: "customer", fields: ["id", "metadata"], filters: { id: cart.customer_id } })
    if (isTrue((customers[0] as { metadata?: Record<string, unknown> | null } | undefined)?.metadata?.cod_blocked)) {
      reasons.push({ code: "account", message: "Cash on delivery isn't available on your account. Please pay online." })
    } else if ((await returnRisk(container, cart.customer_id)).level === "high") {
      // High return-abuse risk (#45): no cash on delivery.
      reasons.push({ code: "account", message: "Cash on delivery isn't available on your account. Please pay online." })
    } else if (owed.length) {
      reasons.push({ code: "refusal_charge", message: `Please pay online this time. Your total includes the courier cost: ${owedText(owed)}. After that you can use cash on delivery again.` })
    } else if (rules.max_open_orders > 0) {
      const open = await openCodOrders(container, cart.customer_id)
      if (open.length >= rules.max_open_orders) {
        const which = open.length === 1 && open[0] ? `your cash on delivery order #${open[0]}` : open.length === 1 ? "your last cash on delivery order" : "your earlier cash on delivery orders"
        reasons.push({ code: "open_order", message: `You can use cash on delivery again once ${which} ${open.length === 1 ? "is" : "are"} delivered and the return period is over. Please pay online for now.` })
      }
    }
  }

  const items = (cart.items ?? []).filter((i): i is NonNullable<typeof i> => !!i && !refusalChargeOf(i))
  const productIds = [...new Set(items.map((i) => i.product_id).filter((id): id is string => !!id))]
  const { data: products } = productIds.length
    ? await query.graph({ entity: "product", fields: ["id", "metadata", "categories.metadata", "seller.cod_allowed"], filters: { id: productIds } })
    : { data: [] }
  const byId = new Map((products as unknown as ProductRow[]).map((p) => [p.id, p]))
  const allows = (p: ProductRow | undefined) =>
    !!p && !isFalse(p.metadata?.cod_allowed) && !(p.categories ?? []).some((c) => isFalse(c?.metadata?.cod_allowed)) && p.seller?.cod_allowed !== false
  const blocking = items.filter((i) => !allows(i.product_id ? byId.get(i.product_id) : undefined)).map((i) => ({ line_item_id: i.id, title: String(i.product_title ?? i.title ?? "An item") }))
  if (blocking.length) {
    const names = blocking.map((b) => b.title)
    reasons.push({ code: "items", message: `Not available for ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`}. Pay online, or remove ${names.length === 1 ? "it" : "them"} to use cash on delivery.` })
  }

  if (!(cart.shipping_methods ?? []).some(Boolean) || !deliverable) {
    reasons.push({ code: "no_delivery", message: "Choose delivery first." })
  } else if (totalWithFee > rules.max_order_total) {
    reasons.push({ code: "over_limit", message: `Cash on delivery is for orders up to ${rupees(rules.max_order_total)}. Please pay online.` })
  }

  const pin = cart.shipping_address?.postal_code?.trim()
  if (pin && !takesCod(pin, parseShippingRules(brand?.shipping_rules).rules)) {
    reasons.push({ code: "pincode", message: `Cash on delivery isn't available at ${pin}. Please pay online.` })
  }

  return { available: reasons.length === 0, selected, fee: rules.fee, max_order_total: rules.max_order_total, total_with_fee: totalWithFee, reasons, blocking_items: blocking }
}
