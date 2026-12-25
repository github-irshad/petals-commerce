import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listMyOrders, type OrderTab } from "../../../../lib/shopper-orders"
import { withCareList } from "../../../../lib/order-care/shopper-view"

/**
 * GET /store/v1/orders?tab=&limit=&offset= (#181): the signed-in shopper's
 * own orders, newest first, one per checkout (SBM-1001) with each seller
 * package's status. Medusa's /store/orders lists every seller order and the
 * archived checkout record separately, so the storefront uses this.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const q = req.validatedQuery as { tab: OrderTab; limit: number; offset: number }
  res.json(await withCareList(req.scope, await listMyOrders(req.scope, req.auth_context.actor_id, q)))
}
