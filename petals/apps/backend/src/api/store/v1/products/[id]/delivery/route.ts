import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { type DeliveryCheckQuery, productDelivery } from "../../../../../../lib/delivery"

/**
 * GET /store/v1/products/:id/delivery?pincode= (#87): "Check delivery" on
 * the product page. Says whether the product can reach the PIN code and the
 * earliest and latest arrival dates (seller's dispatch days plus the zone's
 * transit days, working days Monday to Saturday). Published products in the
 * key's sales channels only.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const { pincode } = req.validatedQuery as z.infer<typeof DeliveryCheckQuery>
  res.json(await productDelivery(req.scope, channelIds, req.params.id, pincode))
}
