import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listFeeDocuments, type FeeDocumentsQueryType } from "../../../../lib/fee-invoices/issue"

/** GET /admin/v1/fee-documents: every fee invoice and credit note, newest first (#123). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await listFeeDocuments(req.scope, req.validatedQuery as FeeDocumentsQueryType))
}
