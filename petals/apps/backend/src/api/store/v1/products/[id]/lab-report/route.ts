import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { loadLabReportState, publicLabReport } from "../../../../../../lib/lab-report"
import { assertStoreProductVisible } from "../../../../../../lib/store-product"

/**
 * GET /store/v1/products/:id/lab-report: lab name, NABL certificate,
 * report date and batch for the product page (#85). The PDF is at
 * ./lab-report/file. Only published products in the key's sales channels.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  await assertStoreProductVisible(req, req.params.id)
  const { report } = await loadLabReportState(req.scope, req.params.id)
  res.json({ lab_report: publicLabReport(report) })
}
