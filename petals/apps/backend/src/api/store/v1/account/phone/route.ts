import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { changePhone } from "../../../../../lib/shopper-profile"

/**
 * POST /store/v1/account/phone { phone, code } (#162): move the account to the
 * new number. Ends every other session; returns a fresh token for this device.
 */
export async function POST(req: AuthenticatedMedusaRequest<{ phone: string; code: string }>, res: MedusaResponse) {
  res.json(await changePhone(req.scope, req.auth_context.actor_id, req.auth_context.auth_identity_id, req.validatedBody.phone, req.validatedBody.code))
}
