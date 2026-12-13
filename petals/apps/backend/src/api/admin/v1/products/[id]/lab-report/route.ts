import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { LabReportFieldsType } from "../../../../../../lib/lab-report"
import { labReportResponse, saveLabReport } from "../../../../../../lib/lab-report-http"

/** GET /admin/v1/products/:id/lab-report: the lab report and whether the category needs one (#85). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await labReportResponse(req.scope, req.params.id))
}

/** POST /admin/v1/products/:id/lab-report: multipart, details as fields plus the PDF in "file". */
export async function POST(req: AuthenticatedMedusaRequest<LabReportFieldsType>, res: MedusaResponse) {
  res.json(await saveLabReport(req, { actor: req.auth_context.actor_id, actor_type: "admin" }))
}
