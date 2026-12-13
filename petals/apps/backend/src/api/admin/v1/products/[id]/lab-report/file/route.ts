import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendLabReportFile } from "../../../../../../../lib/lab-report-http"

/** GET /admin/v1/products/:id/lab-report/file: the lab report PDF (#85). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await sendLabReportFile(req.scope, req.params.id, res, "inline")
}
