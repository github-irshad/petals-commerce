import { createPromotionsWorkflow, updateCartPromotionsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { PromotionActions } from "@medusajs/framework/utils"
import { checkCouponsForCart, checkCouponsWithinLimit } from "../../lib/discounts"

/*
 * Coupon limits (#266): a percentage coupon that would cost us more than the
 * money rules allow can't be saved, and a shopper can't add codes that pass
 * the limit or need a bigger bag. Throwing rolls the change back.
 */
const ids = (promotions: unknown) => ((promotions ?? []) as ({ id: string } | null)[]).filter((p): p is { id: string } => !!p).map((p) => p.id)

createPromotionsWorkflow.hooks.promotionsCreated(async ({ promotions }, { container }) => {
  await checkCouponsWithinLimit(container, ids(promotions))
})

updatePromotionsWorkflow.hooks.promotionsUpdated(async ({ promotions }, { container }) => {
  await checkCouponsWithinLimit(container, ids(promotions))
})

updateCartPromotionsWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  const codes = input.promo_codes ?? []
  if (!codes.length || input.action === PromotionActions.REMOVE) return
  await checkCouponsForCart(container, input.cart_id ?? (cart as { id: string }).id, codes, input.action !== PromotionActions.REPLACE)
})
