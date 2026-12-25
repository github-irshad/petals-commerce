import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { myTicket } from "../../../../../../lib/support-shopper"
import type { EscalateTicketType } from "../../../../../../lib/support"
import { escalateTicketWorkflow } from "../../../../../../workflows/support-thread"

/**
 * POST /store/v1/tickets/:id/escalate (#186): pass the shopper's own open
 * problem to the grievance officer. Opens a linked grievance with the
 * 48-hour and one-month dates; the acknowledgement email (#47) goes to the
 * account's confirmed email only (none: our team acknowledges it by hand).
 */
export async function POST(req: AuthenticatedMedusaRequest<EscalateTicketType>, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  await myTicket(req.scope, customerId, req.params.id)
  const c = await req.scope.resolve(Modules.CUSTOMER).retrieveCustomer(customerId, { select: ["first_name", "last_name", "email", "phone", "has_account"] })
  const { result } = await escalateTicketWorkflow(req.scope).run({
    input: {
      ticket_id: req.params.id,
      customer_id: customerId,
      reason: req.validatedBody.reason,
      contact: {
        name: [c.first_name, c.last_name].filter(Boolean).join(" ") || null,
        // Only a confirmed email (customer.email is set by email verification, #34).
        email: c.has_account && c.email ? c.email.toLowerCase() : null,
        phone: c.phone?.replace(/^\+91/, "") ?? null,
      },
    },
  })
  res.status(201).json({ grievance: { id: result.id, reference: result.reference, acknowledge_by: result.acknowledge_by, resolve_by: result.resolve_by }, ticket: await myTicket(req.scope, customerId, req.params.id) })
}
