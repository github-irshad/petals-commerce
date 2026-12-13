import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import type { LabReportFieldsType } from "../../../../../../lib/lab-report"
import { labReportResponse, saveLabReport } from "../../../../../../lib/lab-report-http"
import { assertSellerOwnsProduct } from "../../../../../../workflows/seller-product"

/** GET /seller/v1/products/:id/lab-report: the product's lab report and whether it needs one (#85). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  res.json(await labReportResponse(req.scope, req.params.id))
}

/**
 * POST /seller/v1/products/:id/lab-report: multipart, the details as form
 * fields plus the PDF in "file" (the PDF is optional when only the details
 * change). Locked while under review; a live product goes back to review.
 */
export async function POST(req: AuthenticatedMedusaRequest<LabReportFieldsType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  res.json(await saveLabReport(req, { actor: sellerUserId, actor_type: "seller", seller_id: sellerId }))
}
