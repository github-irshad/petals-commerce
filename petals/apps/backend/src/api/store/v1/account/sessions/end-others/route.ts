import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { endOtherSessions, renewCustomerToken, sessionIdOf } from "../../../../../../lib/shopper-session"

/**
 * POST /store/v1/account/sessions/end-others (#166, #35): sign out on every
 * other device. Returns a fresh token for this device; the storefront either
 * keeps it or signs this device out too.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await endOtherSessions(req.scope, req.auth_context.auth_identity_id, sessionIdOf(req))
  res.json({ token: await renewCustomerToken(req, req.auth_context.actor_id, req.auth_context.auth_identity_id) })
}
