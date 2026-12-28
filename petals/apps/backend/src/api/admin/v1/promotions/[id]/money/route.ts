import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { couponMoneyMetadata, readCouponMoney, type CouponMoney } from "../../../../../../lib/discounts"
import { moneyRulesAt } from "../../../../../../lib/money-rules"

async function load(req: AuthenticatedMedusaRequest<any>) {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "promotion", fields: ["id", "metadata"], filters: { id: req.params.id } })
  const promotion = data[0] as { id: string; metadata: Record<string, unknown> | null } | undefined
  if (!promotion) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Promotion not found.")
  return promotion
}

/** GET /admin/v1/promotions/:id/money: who pays for this coupon and its minimum cart; null follows the money rules (#266). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const [promotion, { rules }] = await Promise.all([load(req), moneyRulesAt(req.scope)])
  res.json({ money: readCouponMoney(promotion.metadata), rules: rules.discounts })
}

/** POST /admin/v1/promotions/:id/money. Orders already placed keep their split. Refused when the coupon would cost us more than the limit. */
export async function POST(req: AuthenticatedMedusaRequest<CouponMoney>, res: MedusaResponse) {
  const promotion = await load(req)
  // The limit is checked by the workflow's promotionsUpdated hook, which undoes the change when it is passed.
  await updatePromotionsWorkflow(req.scope).run({ input: { promotionsData: [{ id: promotion.id, metadata: couponMoneyMetadata(promotion.metadata, req.validatedBody) }] } })
  const { rules } = await moneyRulesAt(req.scope)
  res.json({ money: req.validatedBody, rules: rules.discounts })
}
