import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { categoryParents, FEE_GST_PERCENT, feeTableAt } from "../../../../lib/fees"
import { COMMISSION_MODULE } from "../../../../modules/commission"
import type CommissionModuleService from "../../../../modules/commission/service"
import type { AdminCreateFeeVersionType, AdminFeeVersionsQueryType } from "./validators"

/** Clocks differ a little between the admin's computer and the server. */
const CLOCK_SLACK_MS = 5 * 60 * 1000

/** GET /admin/v1/fee-versions: the seller fees in force now, and every published version, newest first (#119). */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminFeeVersionsQueryType>, res: MedusaResponse) {
  const { limit, offset } = req.validatedQuery as AdminFeeVersionsQueryType
  const fees = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const [current, [rows, count]] = await Promise.all([
    feeTableAt(req.scope),
    fees.listAndCountFeeVersions({}, { select: ["id", "effective_from", "rules", "note", "created_by", "created_at"], order: { effective_from: "DESC" }, skip: offset, take: limit }),
  ])
  res.json({ current, gst_percent: FEE_GST_PERCENT, versions: rows, count, limit, offset })
}

/**
 * POST /admin/v1/fee-versions: publish new seller fees. They apply only to
 * orders placed from `effective_from`; earlier orders keep the fees frozen in
 * their terms. A version is never edited and can't start in the past.
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminCreateFeeVersionType>, res: MedusaResponse) {
  const { effective_from, note, rules } = req.validatedBody
  const fees = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const now = new Date()
  if (effective_from && effective_from.getTime() < now.getTime() - CLOCK_SLACK_MS) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "New fees can't start in the past. Pick a later time.")
  }
  const from = effective_from && effective_from > now ? effective_from : now
  const [[latest], parents] = await Promise.all([fees.listFeeVersions({}, { order: { effective_from: "DESC" }, take: 1 }), categoryParents(req.scope)])
  if (latest && from <= new Date(latest.effective_from)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "New fees must start after the latest version. Remove the planned version first if it is wrong.")
  }
  const unknown = rules.categories.find((c) => !parents.has(c.category_id))
  if (unknown) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Category ${unknown.category_id} doesn't exist. Reload the page and try again.`)
  const created = await fees.createFeeVersions({
    effective_from: from,
    note: note || null,
    rules: rules as unknown as Record<string, unknown>,
    created_by: req.auth_context.actor_id,
  })
  res.status(201).json({ version: { id: created.id, effective_from: created.effective_from, rules: created.rules, note: created.note } })
}
