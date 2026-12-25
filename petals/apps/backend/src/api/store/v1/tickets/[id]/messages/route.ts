import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { myTicket } from "../../../../../../lib/support-shopper"
import type { ShopperReplyType } from "../../../../../../lib/support"
import { replyToTicketWorkflow } from "../../../../../../workflows/support-thread"

/**
 * POST /store/v1/tickets/:id/messages (#186): the shopper replies on their
 * own ticket (multipart: body, up to 3 photos in "photos", checked by their
 * bytes, re-encoded and stored privately). A ticket waiting for them goes
 * back to our team. Not on a resolved (reopen first) or escalated ticket.
 */
export async function POST(req: AuthenticatedMedusaRequest<ShopperReplyType>, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  await myTicket(req.scope, customerId, req.params.id)
  const files = ((req as unknown as { files?: { buffer: Buffer }[] }).files ?? []).filter((f) => f.buffer?.length)
  await replyToTicketWorkflow(req.scope).run({
    input: { ticket_id: req.params.id, author_type: "shopper", author_id: customerId, body: req.validatedBody.body, photos_base64: files.map((f) => f.buffer.toString("base64")) },
  })
  res.status(201).json({ ticket: await myTicket(req.scope, customerId, req.params.id) })
}
