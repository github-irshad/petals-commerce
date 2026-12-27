import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { creditFeeInvoice, type AdminCreditFeesType } from "../../../../../../lib/fee-invoices/issue"

/** POST /admin/v1/fee-documents/:id/credit: gives back part of a fee invoice with a credit note (#123). The invoice itself never changes. */
export async function POST(req: AuthenticatedMedusaRequest<AdminCreditFeesType>, res: MedusaResponse) {
  res.status(201).json({ credit_note: await creditFeeInvoice(req.scope, req.params.id, req.validatedBody, req.auth_context.actor_id) })
}
