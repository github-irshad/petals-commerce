import type { MoneyRules, ReturnCaseId, ShippedCaseId } from "./money-rules"

/*
 * Who pays when a package comes back or never arrives (#267, lifecycles
 * §4.1): the one place it is worked out, from the money rules frozen on the
 * order. The refund uses it now; the payout ledger and the profit per order
 * use the same figures.
 */

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100)
const rupees = (p: number) => p / 100

/** What the shopper gets back, and what was taken off. In ₹. */
export type RefundBreakdown = {
  /** What the shopper paid for the items that came back. */
  items: number
  /** Of the delivery charge they paid. */
  delivery: number
  /** Taken off for the courier back. */
  return_courier: number
  /** Taken off for the payment provider's charge. */
  gateway: number
  amount: number
}

/** Kept with the refund, so the shopper and our team can see what came off and why. */
export type RefundRecord = RefundBreakdown & { case: ShippedCaseId }

export type CaseInput = {
  /** What the shopper paid for the items that come back, tax and discounts included. */
  items: number
  /** What they paid for delivery, when the whole package comes back; 0 when only part of it does. */
  delivery: number
  /** Paid online, so the payment provider kept its charge and there is money to take from. */
  online: boolean
}

/** One case, in ₹: the refund, and each side's part of the costs. Whole paise, and every cost is paid in full by someone. */
export function settleCase(rules: MoneyRules, id: ShippedCaseId, input: CaseInput) {
  const rule = rules.cases[id]
  const items = paise(Math.max(0, input.items))
  const delivery = paise(Math.max(0, input.delivery))
  const split = (cost: number, s: { shopper: number; seller: number }) => {
    const byShopper = Math.round((cost * s.shopper) / 100)
    const bySeller = Math.min(cost - byShopper, Math.round((cost * s.seller) / 100))
    return { shopper: byShopper, seller: bySeller, platform: cost - byShopper - bySeller }
  }
  // The courier out is taken as the delivery charge, which the shopper has already paid.
  const forward = split(delivery, rule.forward)
  const back = split(paise(rules.costs.return_courier), rule.return)
  const gateway = split(input.online ? Math.round(((items + delivery) * rules.costs.gateway_percent) / 100) : 0, rule.gateway)
  const deliveryBack = delivery - forward.shopper
  // Never more than the refund: what it can't cover is ours.
  const backTaken = Math.min(back.shopper, items + deliveryBack)
  const gatewayTaken = Math.min(gateway.shopper, items + deliveryBack - backTaken)
  const refund: RefundBreakdown = {
    items: rupees(items),
    delivery: rupees(deliveryBack),
    return_courier: rupees(backTaken),
    gateway: rupees(gatewayTaken),
    amount: rupees(items + deliveryBack - backTaken - gatewayTaken),
  }
  return {
    refund,
    seller: {
      keep_fees: rule.keep_fees,
      forward: rupees(forward.seller),
      return_courier: rupees(back.seller),
      gateway: rupees(gateway.seller),
      charge: rule.seller_charge,
    },
    platform: {
      forward: rupees(forward.platform),
      return_courier: rupees(back.platform + back.shopper - backTaken),
      gateway: rupees(gateway.platform + gateway.shopper - gatewayTaken),
    },
  }
}

/** Why an item comes back → who caused it. Not what the shopper was promised: the seller's side. */
const REASON_CASE: Record<string, ReturnCaseId> = {
  too_small: "return_fit",
  too_big: "return_fit",
  doesnt_fit: "return_fit",
  uncomfortable: "return_fit",
  damaged: "return_seller_fault",
  different_from_photos: "return_seller_fault",
  not_as_expected: "return_seller_fault",
  wrong_item: "return_seller_fault",
  changed_mind: "return_changed_mind",
}
export const reasonCase = (reason: string): ReturnCaseId => REASON_CASE[reason] ?? "return_seller_fault"

/** One parcel, one case: with mixed reasons the one kindest to the shopper counts. */
export function returnCase(reasons: string[]): ReturnCaseId {
  const cases = reasons.map(reasonCase)
  return cases.includes("return_seller_fault") || !cases.length ? "return_seller_fault" : cases.includes("return_fit") ? "return_fit" : "return_changed_mind"
}

/** What the shopper is told before they return or refuse something, per case, for the rules given. */
export const refundTerms = (rules: MoneyRules, opts: { online: boolean }) =>
  Object.fromEntries((["return_seller_fault", "return_fit", "return_changed_mind", ...(opts.online ? (["refused_prepaid", "not_reached_prepaid", "courier_failed"] as const) : [])] as const).map((id) => [id, shopperTerms(rules, id, opts)])) as Partial<Record<ShippedCaseId, string>>

/** What a refused cash on delivery package means for the shopper's next order (#271); null while nothing is charged. */
export const refusedCodTerms = (rules: MoneyRules) =>
  rules.refusals.charge_next_order ? `The courier cost is added to your next order: the delivery charge${rules.costs.return_courier > 0 ? ` plus ${inr(rules.costs.return_courier)} for the courier back` : ""}. You see it before you pay.` : null

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const part = (share: number) => (share === 100 ? "" : `${share}% of `)

/** What the shopper is told about a case before it happens: what comes off the refund, in one or two sentences. */
export function shopperTerms(rules: MoneyRules, id: ShippedCaseId, opts: { online: boolean }): string {
  const rule = rules.cases[id]
  const off: string[] = []
  if (rule.return.shopper > 0 && rules.costs.return_courier > 0) off.push(`${inr(rupees(Math.round((paise(rules.costs.return_courier) * rule.return.shopper) / 100)))} for the courier back`)
  if (opts.online && rule.gateway.shopper > 0 && rules.costs.gateway_percent > 0) off.push(`${part(rule.gateway.shopper)}the payment charge (${rules.costs.gateway_percent}% of what you paid)`)
  const delivery = rule.forward.shopper === 100 ? "The delivery charge isn't refunded." : rule.forward.shopper > 0 ? `You get ${100 - rule.forward.shopper}% of the delivery charge back.` : "The delivery charge is refunded too when the whole package comes back."
  return off.length ? `We take ${off.join(" and ")} off your refund. ${delivery}` : `Nothing is taken off what you paid for the items. ${delivery}`
}
