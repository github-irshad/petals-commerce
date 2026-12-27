import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { feeDocumentPdf } from "../../../../../../lib/fee-invoices/issue"
import { sendPdf } from "../../../../../../lib/invoicing/http"
import { getSellerContext } from "../../../../../../lib/seller-context"

/** GET /seller/v1/fee-documents/:id/pdf: one of the seller's own fee invoices or credit notes (#123). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const { name, pdf } = await feeDocumentPdf(req.scope, req.params.id, sellerId)
  sendPdf(res, name, pdf)
}
