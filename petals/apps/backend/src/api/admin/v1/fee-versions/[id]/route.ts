import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { COMMISSION_MODULE } from "../../../../../modules/commission"
import type CommissionModuleService from "../../../../../modules/commission/service"

/** DELETE /admin/v1/fee-versions/:id: remove planned fees that haven't started. Fees that have applied stay on record. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const fees = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const [row] = await fees.listFeeVersions({ id: req.params.id }, { take: 1 })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Fee version not found.")
  if (new Date(row.effective_from) <= new Date()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "These fees have already started. Publish a new version instead.")
  await fees.softDeleteFeeVersions([row.id])
  res.json({ id: row.id, deleted: true })
}
