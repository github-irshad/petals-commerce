import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { claimShopperCart, type ClaimCart } from "../../../../../lib/shopper-cart"

/**
 * POST /store/v1/carts/mine (#79): the signed-in shopper's bag for this
 * store, the same on every device. Send the guest bag they had before
 * signing in as `cart_id`: its items move into the account bag (within the
 * bag limits), or it becomes the account bag if they had none. Returns
 * `cart_id: null` when they have no bag yet.
 */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof ClaimCart>>, res: MedusaResponse) {
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const cart_id = await claimShopperCart(req.scope, req.auth_context.actor_id, channelIds, req.validatedBody.cart_id)
  res.json({ cart_id })
}
