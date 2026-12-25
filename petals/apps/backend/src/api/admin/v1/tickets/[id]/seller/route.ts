import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { AdminAskSellerType } from "../../../../../../lib/support"
import { adminTicket } from "../../../../../../lib/support-admin"
import { askSellerWorkflow } from "../../../../../../workflows/support-seller"

/**
 * POST /admin/v1/tickets/:id/seller (#93): the issue is with the item, so
 * bring in the seller of the ticket's package. Our team then contacts the
 * seller (Seller Centre's own screen comes later).
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminAskSellerType>, res: MedusaResponse) {
  if (!/^tkt_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  await askSellerWorkflow(req.scope).run({ input: { ticket_id: req.params.id, package_order_id: req.validatedBody.package_order_id } })
  res.json({ ticket: await adminTicket(req.scope, req.params.id) })
}
