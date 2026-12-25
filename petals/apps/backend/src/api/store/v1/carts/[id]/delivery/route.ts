import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { cartDeliveryQuote } from "../../../../../../lib/delivery/cart"

/**
 * GET /store/v1/carts/:id/delivery (#40, #88): the bag's delivery, one
 * package per seller with its charge and arrival dates, and the total the
 * "Standard delivery" option charges. Same access as Medusa's own cart
 * routes (whoever holds the cart id), except that a cart that belongs to a
 * shopper with an account is only shown to that shopper (guest checkouts stay
 * visible to the cart holder), and only in the key's sales channels.
 *
 * Packages are listed even before there is an address (seller, city, lines,
 * brand, returnable). `?pincode=` prices a bag with no address yet, e.g. the
 * PIN code checked on a product page; the cart's own address always wins.
 */
const Query = z.object({ pincode: z.string().trim().regex(/^[1-8]\d{5}$/, "Enter a 6-digit PIN code.").optional() }).strict()

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const parsed = Query.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues[0]?.message ?? "Enter a 6-digit PIN code.")
  }
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "customer.has_account", "sales_channel_id", "completed_at"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as { id: string; customer_id?: string | null; customer?: { has_account?: boolean | null } | null; sales_channel_id?: string | null; completed_at?: unknown } | undefined
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  if (!cart || cart.completed_at || !cart.sales_channel_id || !channelIds.includes(cart.sales_channel_id) || (cart.customer_id && cart.customer?.has_account !== false && cart.customer_id !== me)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bag not found.")
  }
  const quote = await cartDeliveryQuote(req.scope, cart.id, new Date(), { previewPincode: parsed.data.pincode })
  res.json({
    delivery: {
      ...quote,
      packages: quote.packages.map(({ seller_id: _s, ...p }) => p),
    },
  })
}
