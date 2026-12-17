import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendChangePhoneCode } from "../../../../../../lib/shopper-profile"

/** POST /store/v1/account/phone/code { phone } (#162): text a code to the new number. */
export async function POST(req: AuthenticatedMedusaRequest<{ phone: string }>, res: MedusaResponse) {
  res.status(202).json(await sendChangePhoneCode(req.scope, req.auth_context.actor_id, req.validatedBody.phone))
}
