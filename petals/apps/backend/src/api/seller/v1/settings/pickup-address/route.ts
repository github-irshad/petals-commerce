import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { confirmSellerPassword, sellerAccountSettings } from "../../../../../lib/seller-changes"
import { changeSellerPickupWorkflow } from "../../../../../workflows/seller-change"
import type { SellerPickupChangeType } from "../../onboarding/validators"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/pickup-address: where couriers collect from, in use at once, with the password again (#131). */
export async function POST(req: AuthenticatedMedusaRequest<SellerPickupChangeType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  await confirmSellerPassword(req, req.validatedBody.current_password)
  await changeSellerPickupWorkflow(req.scope).run({ input: { seller_id: me.sellerId, pickup: req.validatedBody.pickup } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
