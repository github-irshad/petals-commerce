import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { sendLabReportFile } from "../../../../../../../lib/lab-report-http"
import { assertStoreProductVisible } from "../../../../../../../lib/store-product"

/** GET /store/v1/products/:id/lab-report/file: "View full report", the PDF, opened in the browser (#85). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  await assertStoreProductVisible(req, req.params.id)
  await sendLabReportFile(req.scope, req.params.id, res, "inline")
}
