import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSellerChanges, type AdminSellerChangesQueryType } from "../../../../lib/seller-changes"

/** GET /admin/v1/seller-changes: bank, business and close-account requests, waiting ones first by age (#131). */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminSellerChangesQueryType>, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.json(await listSellerChanges(req.scope, req.validatedQuery as AdminSellerChangesQueryType))
}
