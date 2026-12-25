import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SHOPPER_MESSAGES_MODULE } from "../../../../../../modules/shopper-messages"
import type ShopperMessagesModuleService from "../../../../../../modules/shopper-messages/service"

/**
 * GET /admin/v1/customers/:id/messages?limit=&offset= (#92): the SMS and
 * WhatsApp messages sent to one shopper, newest first. Never the text or
 * the full number: template, channel (and whether it fell back), last 4
 * digits, status and failure code.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { limit, offset } = req.validatedQuery as { limit: number; offset: number }
  const svc = req.scope.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const [rows, count] = await svc.listAndCountMessageLogs(
    { customer_id: req.params.id },
    { select: ["id", "template", "channel", "fell_back", "to_last4", "status", "failure_code", "resource_type", "resource_id", "sent_at", "created_at"], order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset }
  )
  res.json({ messages: rows, count, limit, offset })
}
