import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import { couriersForPackage } from "../../../../../../lib/shipping/courier-options"

/** GET /seller/v1/orders/:id/couriers (EC-309): couriers that take the packed box, with their price. Nothing is booked. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  res.setHeader("Cache-Control", "private, no-store")
  res.json({ couriers: await couriersForPackage(req.scope, order_id) })
}
