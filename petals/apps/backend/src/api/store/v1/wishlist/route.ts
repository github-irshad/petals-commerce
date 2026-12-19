import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { addToWishlist, listWishlist, type WishlistQuery } from "../../../../lib/wishlist"

type Req = AuthenticatedMedusaRequest & { publishable_key_context?: { sales_channel_ids?: string[] } }

/** GET /store/v1/wishlist (#86): the signed-in shopper's saved products as product cards, newest first. */
export async function GET(req: Req, res: MedusaResponse) {
  res.json(await listWishlist(req.scope, req.auth_context.actor_id, req.publishable_key_context?.sales_channel_ids ?? [], req.validatedQuery as z.infer<typeof WishlistQuery>))
}

/** POST /store/v1/wishlist { product_id } (#86): save a product. Saving it twice is fine. */
export async function POST(req: Req & { validatedBody: { product_id: string } }, res: MedusaResponse) {
  await addToWishlist(req.scope, req.auth_context.actor_id, req.publishable_key_context?.sales_channel_ids ?? [], req.validatedBody.product_id)
  res.json({ saved: true })
}
