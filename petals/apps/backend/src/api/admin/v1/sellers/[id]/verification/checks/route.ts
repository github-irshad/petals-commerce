import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { recordSellerCheckWorkflow } from "../../../../../../../workflows/seller-verification"
import { parseSellerId, type AdminRecordSellerCheckType } from "../../../validators"

/** POST /admin/v1/sellers/:id/verification/checks: mark one check verified or rejected. */
export async function POST(req: AuthenticatedMedusaRequest<AdminRecordSellerCheckType>, res: MedusaResponse) {
  const { result } = await recordSellerCheckWorkflow(req.scope).run({
    input: { ...req.validatedBody, seller_id: parseSellerId(req.params.id), admin_id: req.auth_context.actor_id },
  })
  res.status(201).json({
    check: { id: result.id, type: result.type, subject_id: result.subject_id, status: result.status, notes: result.notes, checked_at: result.checked_at },
  })
}
