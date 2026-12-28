import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { feeDocumentPdf } from "../../../../../../lib/fee-invoices/issue"
import { sendPdf } from "../../../../../../lib/invoicing/http"

/** GET /admin/v1/fee-documents/:id/pdf (#123). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { name, pdf } = await feeDocumentPdf(req.scope, req.params.id)
  sendPdf(res, name, pdf)
}
