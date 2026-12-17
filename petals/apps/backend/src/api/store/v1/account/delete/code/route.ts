import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendDeleteCode } from "../../../../../../lib/shopper-account"

/** POST /store/v1/account/delete/code: text a code to the account's own number to confirm deleting it (#39). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.status(202).json(await sendDeleteCode(req.scope, req.auth_context.actor_id))
}
