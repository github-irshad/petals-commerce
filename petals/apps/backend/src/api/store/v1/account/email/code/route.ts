import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendShopperEmailCodeWorkflow } from "../../../../../../workflows/shopper-email-code"

/** POST /store/v1/account/email/code { email } (#34): email a code to confirm this address. */
export async function POST(req: AuthenticatedMedusaRequest<{ email: string }>, res: MedusaResponse) {
  const { result } = await sendShopperEmailCodeWorkflow(req.scope).run({ input: { customer_id: req.auth_context.actor_id, email: req.validatedBody.email } })
  res.status(202).json({ sent_to: result.sent_to })
}
