import { SELLER_AGREEMENT_V1_1 } from "./seller-agreement-v1-1"

const text = (from: string, to: string) => (content: string) => {
  if (!content.includes(from)) throw new Error(`Seller agreement 1.2: the text to change isn't in 1.1: ${from.slice(0, 40)}`)
  return content.replace(from, to)
}

/**
 * Seller agreement, version 1.2: only coupons (6.5, new) and who pays
 * courier costs (8.2) change from 1.1, to match the money rules of #266 and
 * #267 (27 Dec 2026). DRAFT for legal review before launch, like 1.0 and 1.1.
 *
 * Never edit a published version. A change is a new file and a new
 * policy_version row; sellers are asked to accept it again.
 */
export const SELLER_AGREEMENT_V1_2 = {
  type: "seller_agreement" as const,
  version: "1.2",
  effective_from: "2026-12-28T00:00:00.000Z",
  content: [
    text("Version 1.1 · effective 27 December 2026", "Version 1.2 · effective 28 December 2026"),
    text(
      "6.4 We issue a monthly tax invoice for our fees. Corrections are made by credit note.",
      "6.4 We issue a monthly tax invoice for our fees. Corrections are made by credit note.\n\n6.5 When we pay for a shopper's coupon, your fees and payout are worked out on the price before our part of it, so the coupon doesn't lower what you get. A coupon you agree to pay for lowers your sale price."
    ),
    text(
      "8.2 Shipping costs on incomplete orders follow the rules published in Seller Centre. In short: you pay shipping both ways for returns caused by you (wrong, damaged or expired items) and return shipping for returns at the shopper's choice and for cancellations after dispatch; we bear the cost of shopper refusals of cash on delivery, fraud and courier failures for now.",
      "8.2 Who pays the courier on incomplete orders follows the rules in force when the order was placed. Today: you pay both ways for returns caused by you (wrong, damaged, expired or not as described) and the return courier when the size or fit isn't right; a shopper who changes their mind, or refuses a parcel they paid for, pays both ways; you and we share equally the courier cost of a cash on delivery parcel the shopper refuses or can't be reached for; we bear the cost of courier failures."
    ),
  ].reduce((content, change) => change(content), SELLER_AGREEMENT_V1_1.content),
}
