import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendCurrentPhoneCode } from "../../../../../../lib/shopper-profile"

/** POST /store/v1/account/phone/current-code (#162): text a code to the current number, the first step of changing it. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.status(202).json(await sendCurrentPhoneCode(req.scope, req.auth_context.actor_id))
}
