import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../../lib/seller-onboarding"
import { uploadSellerDocumentWorkflow } from "../../../../../workflows/seller-documents"
import type { SellerDocumentUploadType } from "../validators"

/**
 * POST /seller/v1/onboarding/documents (multipart/form-data: `type`, `file`).
 * PDF or photo up to 10 MB, checked by its bytes, encrypted, stored in the
 * private bucket. Seen only by the onboarding team.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerDocumentUploadType>, res: MedusaResponse) {
  const { sellerId, sellerUserId, role } = await getSellerContext(req, { allowOnboarding: true })
  if (role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change sign-up details.")
  }
  const file = (req as unknown as { file?: { buffer: Buffer } }).file
  if (!file?.buffer?.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a file to upload.")
  }
  await uploadSellerDocumentWorkflow(req.scope).run({
    input: { seller_id: sellerId, type: req.validatedBody.type, file_base64: file.buffer.toString("base64") },
  })
  res.status(201).json({ onboarding: await getOnboardingSummary(req.scope, sellerId, sellerUserId) })
}
