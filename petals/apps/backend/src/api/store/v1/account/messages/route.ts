import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getMessagePrefs, setMessagePrefs, type UpdateMessagePrefsType } from "../../../../../lib/messages/preferences"

/** GET /store/v1/account/messages (#92): the signed-in shopper's own message choices. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ message_preferences: await getMessagePrefs(req.scope, req.auth_context.actor_id) })
}

/**
 * POST /store/v1/account/messages (#92): WhatsApp or SMS first for order
 * updates (which can't be turned off), and the marketing opt-ins, each
 * consent or withdrawal timestamped. Only these fields.
 */
export async function POST(req: AuthenticatedMedusaRequest<UpdateMessagePrefsType>, res: MedusaResponse) {
  res.json({ message_preferences: await setMessagePrefs(req.scope, req.auth_context.actor_id, req.validatedBody) })
}
