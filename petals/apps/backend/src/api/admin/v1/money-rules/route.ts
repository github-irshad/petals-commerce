import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { moneyRulesAt, readMoneyRules } from "../../../../lib/money-rules"
import { COMMISSION_MODULE } from "../../../../modules/commission"
import type CommissionModuleService from "../../../../modules/commission/service"
import type { AdminMoneyRulesQueryType, AdminPublishMoneyRulesType } from "./validators"

/** Clocks differ a little between the admin's computer and the server. */
const CLOCK_SLACK_MS = 5 * 60 * 1000

/** GET /admin/v1/money-rules: the rules in force now, and every published version, newest first (#266). */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminMoneyRulesQueryType>, res: MedusaResponse) {
  const { limit, offset } = req.validatedQuery as AdminMoneyRulesQueryType
  const svc = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const [current, [rows, count]] = await Promise.all([
    moneyRulesAt(req.scope),
    svc.listAndCountMoneyRuleVersions({}, { select: ["id", "effective_from", "rules", "note", "created_by", "created_at"], order: { effective_from: "DESC" }, skip: offset, take: limit }),
  ])
  res.json({ current, versions: rows.map((r) => ({ ...r, rules: readMoneyRules(r.rules) })), count, limit, offset })
}

/**
 * POST /admin/v1/money-rules: publish new money rules. They apply only to
 * orders placed from `effective_from`; earlier orders keep the rules frozen
 * in their terms. A version is never edited and can't start in the past.
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminPublishMoneyRulesType>, res: MedusaResponse) {
  const { effective_from, note, rules } = req.validatedBody
  const svc = req.scope.resolve(COMMISSION_MODULE) as CommissionModuleService
  const now = new Date()
  if (effective_from && effective_from.getTime() < now.getTime() - CLOCK_SLACK_MS) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "New rules can't start in the past. Pick a later time.")
  }
  const from = effective_from && effective_from > now ? effective_from : now
  const [latest] = await svc.listMoneyRuleVersions({}, { order: { effective_from: "DESC" }, take: 1 })
  if (latest && from <= new Date(latest.effective_from)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "New rules must start after the latest version. Remove the planned version first if it is wrong.")
  }
  const created = await svc.createMoneyRuleVersions({ effective_from: from, note: note || null, rules: rules as unknown as Record<string, unknown>, created_by: req.auth_context.actor_id })
  res.status(201).json({ version: { id: created.id, effective_from: created.effective_from, rules: created.rules, note: created.note } })
}
