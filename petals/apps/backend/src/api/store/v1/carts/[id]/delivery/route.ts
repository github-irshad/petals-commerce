import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { cartDeliveryQuote } from "../../../../../../lib/delivery/cart"

/**
 * GET /store/v1/carts/:id/delivery (#40, #88): the bag's delivery, one
 * package per seller with its charge and arrival dates, and the total the
 * "Standard delivery" option charges. Same access as Medusa's own cart
 * routes (whoever holds the cart id), except that a cart that belongs to a
 * shopper is only shown to that shopper, and only in the key's sales channels.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "sales_channel_id", "completed_at"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as { id: string; customer_id?: string | null; sales_channel_id?: string | null; completed_at?: unknown } | undefined
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  if (!cart || cart.completed_at || !cart.sales_channel_id || !channelIds.includes(cart.sales_channel_id) || (cart.customer_id && cart.customer_id !== me)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bag not found.")
  }
  const quote = await cartDeliveryQuote(req.scope, cart.id)
  res.json({
    delivery: {
      ...quote,
      packages: quote.packages.map(({ seller_id: _s, ...p }) => p),
    },
  })
}
