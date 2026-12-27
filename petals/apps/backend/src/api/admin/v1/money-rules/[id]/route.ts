import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { COMMISSION_MODULE } from "../../../../../modules/commission"
import type CommissionModuleService from "../../../../../modules/commission/service"

/** DELETE /admin/v1/money-rules/:id: remove planned rules that haven't started. Rules that have applied stay on record. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const svc = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const [row] = await svc.listMoneyRuleVersions({ id: req.params.id }, { take: 1 })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Money rules version not found.")
  if (new Date(row.effective_from) <= new Date()) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "These rules have already started. Publish a new version instead.")
  await svc.softDeleteMoneyRuleVersions([row.id])
  res.json({ id: row.id, deleted: true })
}
