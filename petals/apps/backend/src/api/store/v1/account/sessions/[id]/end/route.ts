import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { endSession, sessionIdOf } from "../../../../../../../lib/shopper-session"

/**
 * POST /store/v1/account/sessions/:id/end (#206): sign one of the shopper's
 * own devices out. The id "current" is this device.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const id = req.params.id === "current" ? sessionIdOf(req) : req.params.id
  // A sign-in from before devices were recorded has nothing to end.
  if (!id && req.params.id === "current") {
    res.json({ ended: false })
    return
  }
  if (!id || !/^shs_[A-Za-z0-9]{1,60}$/.test(id) || !(await endSession(req.scope, req.auth_context.auth_identity_id, id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That device is already signed out.")
  }
  res.json({ ended: true })
}
