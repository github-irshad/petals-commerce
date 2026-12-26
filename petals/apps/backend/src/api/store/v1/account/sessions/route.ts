import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSessions, sessionIdOf } from "../../../../../lib/shopper-session"

/** GET /store/v1/account/sessions (#206): the devices this shopper is signed in on, latest sign-in first. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.json({ sessions: await listSessions(req.scope, req.auth_context.auth_identity_id, sessionIdOf(req)) })
}
