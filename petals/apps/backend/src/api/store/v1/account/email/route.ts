import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { verifyShopperEmailCodeWorkflow } from "../../../../../workflows/shopper-email-code"

/** POST /store/v1/account/email { code } (#34): confirm the email the code was sent to; it becomes the account's email. */
export async function POST(req: AuthenticatedMedusaRequest<{ code: string }>, res: MedusaResponse) {
  const { result } = await verifyShopperEmailCodeWorkflow(req.scope).run({ input: { customer_id: req.auth_context.actor_id, code: req.validatedBody.code } })
  res.json({ email: result.email, confirmed: true })
}
