import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseChangeId, sellerAccountSettings } from "../../../../../../../lib/seller-changes"
import { decideSellerChangeWorkflow } from "../../../../../../../workflows/seller-change"
import { ownerContext } from "../../../owner"

/** POST /seller/v1/settings/changes/:id/cancel: take back a request that is still being checked (#131). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const me = await ownerContext(req)
  await decideSellerChangeWorkflow(req.scope).run({ input: { change_id: parseChangeId(req.params.id), action: "cancel", seller_id: me.sellerId, actor_id: me.sellerUserId } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
