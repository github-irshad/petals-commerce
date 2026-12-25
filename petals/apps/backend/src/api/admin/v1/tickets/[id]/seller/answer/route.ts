import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { AdminSellerAnswerType } from "../../../../../../../lib/support"
import { adminTicket } from "../../../../../../../lib/support-admin"
import { recordSellerAnswerWorkflow } from "../../../../../../../workflows/support-seller"
import { replyToTicketWorkflow } from "../../../../../../../workflows/support-thread"

/**
 * POST /admin/v1/tickets/:id/seller/answer (#93): record what the seller
 * said. With share_with_shopper it also goes to the shopper as our reply,
 * "Update from <seller>: …" (and the usual "you have a reply" email).
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminSellerAnswerType>, res: MedusaResponse) {
  if (!/^tkt_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  const { answer, share_with_shopper } = req.validatedBody
  await recordSellerAnswerWorkflow(req.scope).run({ input: { ticket_id: req.params.id, answer } })
  if (share_with_shopper) {
    const t = await adminTicket(req.scope, req.params.id)
    await replyToTicketWorkflow(req.scope).run({
      input: { ticket_id: req.params.id, author_type: "team", author_id: req.auth_context.actor_id, body: `Update from ${t.seller?.name ?? "the seller"}: ${answer}`.slice(0, 4000) },
    })
  }
  res.json({ ticket: await adminTicket(req.scope, req.params.id) })
}
