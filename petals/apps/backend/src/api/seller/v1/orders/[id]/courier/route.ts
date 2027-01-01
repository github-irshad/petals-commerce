import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import type { SellerBookCourierType } from "../../../../../../lib/shipping/booking"
import { sellerPackView } from "../../../../../../lib/shipping/packing"
import { recordShipmentEventWorkflow } from "../../../../../../workflows/record-shipment-event"

/**
 * POST /seller/v1/orders/:id/courier (EC-309): the seller books the courier
 * they chose for their packed box, and its pickup. Again after a failure goes
 * on from where it stopped; it never books twice.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerBookCourierType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  const { provider, courier_id } = req.validatedBody
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id, event: "pickup_scheduled", provider, courier_id, actor_type: "seller", actor_id: sellerUserId, seller_id: sellerId },
  })
  res.json(await sellerPackView(req.scope, sellerId, order_id))
}
