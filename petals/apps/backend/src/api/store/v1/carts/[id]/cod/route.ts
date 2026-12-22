import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { codEligibility, ownOpenCart } from "../../../../../../lib/cod"
import { cartDeliveryQuote } from "../../../../../../lib/delivery/cart"

/**
 * GET /store/v1/carts/:id/cod (#89): whether the signed-in shopper's own
 * bag can be paid with cash on delivery, the fee and limit, and if not, why
 * and which items block it.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  await ownOpenCart(req.scope, req.params.id, me, channelIds)
  const quote = await cartDeliveryQuote(req.scope, req.params.id)
  res.json({ cod: await codEligibility(req.scope, req.params.id, quote.deliverable) })
}
