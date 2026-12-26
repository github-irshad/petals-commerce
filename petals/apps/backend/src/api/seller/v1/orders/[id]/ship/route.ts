import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import { sellerPackView, type SellerShipOrderType } from "../../../../../../lib/shipping/packing"
import { selfShipProvider } from "../../../../../../lib/shipping/provider"
import { recordShipmentEventWorkflow } from "../../../../../../workflows/record-shipment-event"

/** POST /seller/v1/orders/:id/ship: handed to the seller's own courier, with its tracking number (#115). */
export async function POST(req: AuthenticatedMedusaRequest<SellerShipOrderType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id, event: "picked_up", provider: selfShipProvider.id, details: req.validatedBody, actor_type: "seller", actor_id: sellerUserId, seller_id: sellerId },
  })
  res.json(await sellerPackView(req.scope, sellerId, order_id))
}
