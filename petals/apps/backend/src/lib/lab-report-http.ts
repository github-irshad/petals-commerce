import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { getPrivateStorage } from "./private-storage"
import { decryptFile } from "./sensitive-data"
import { loadLabReportState, publicLabReport, type LabReportFieldsType } from "./lab-report"
import { saveProductLabReportWorkflow } from "../workflows/product-lab-report"

/** Shared by the seller and admin lab report routes (#85). */
export async function labReportResponse(container: MedusaContainer, productId: string) {
  const state = await loadLabReportState(container, productId)
  if (!state.exists) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  return { required: state.required, report: publicLabReport(state.report), updated_at: state.report?.updated_at ?? null }
}

export async function saveLabReport(
  req: AuthenticatedMedusaRequest<LabReportFieldsType>,
  who: { actor: string; actor_type: "seller" | "admin"; seller_id?: string }
) {
  const file = (req as unknown as { file?: { buffer: Buffer } }).file
  const { result } = await saveProductLabReportWorkflow(req.scope).run({
    input: { product_id: req.params.id, fields: req.validatedBody, file_base64: file?.buffer.toString("base64"), ...who },
  })
  // The old PDF is no longer referenced; remove it (best effort).
  if (result.replaced_key) await getPrivateStorage().delete(result.replaced_key).catch(() => undefined)
  return { ...(await labReportResponse(req.scope, req.params.id)), back_to_review: result.back_to_review }
}

/** Sends the decrypted PDF. Shoppers open it in the browser's PDF viewer. */
export async function sendLabReportFile(container: MedusaContainer, productId: string, res: MedusaResponse, disposition: "inline" | "attachment") {
  const { report } = await loadLabReportState(container, productId)
  if (!report) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No lab report for this product.")
  const pdf = decryptFile(await getPrivateStorage().get(report.file_key), report.file_key)
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `${disposition}; filename="lab-report-${report.batch_no.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "private, max-age=300")
  res.status(200).send(pdf)
}
