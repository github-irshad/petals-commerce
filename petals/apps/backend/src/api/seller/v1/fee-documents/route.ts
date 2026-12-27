import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listFeeDocuments, type FeeDocumentsQueryType } from "../../../../lib/fee-invoices/issue"
import { getSellerContext } from "../../../../lib/seller-context"

/** GET /seller/v1/fee-documents?month=: our fee invoices and credit notes to this seller (#123). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.setHeader("Cache-Control", "private, no-store")
  res.json(await listFeeDocuments(req.scope, { ...(req.validatedQuery as FeeDocumentsQueryType), seller_id: sellerId }))
}
