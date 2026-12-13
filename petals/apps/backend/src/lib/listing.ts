import { MedusaError, ProductStatus } from "@medusajs/framework/utils"

/**
 * Product listing rules (board #104, docs/lifecycles.md §10). Shared by the
 * workflows, the price-change subscriber and the backfill script.
 */
export type ListingStatus = "draft" | "pending" | "live" | "sent_back" | "inactive"
export type ListingMove = "submit" | "approve" | "send_back" | "deactivate" | "price_change" | "edited"

/** The Medusa product status that matches each listing status. */
export const PRODUCT_STATUS: Record<ListingStatus, ProductStatus> = {
  draft: ProductStatus.DRAFT,
  pending: ProductStatus.PROPOSED,
  live: ProductStatus.PUBLISHED,
  sent_back: ProductStatus.REJECTED,
  inactive: ProductStatus.DRAFT,
}

const MOVES: Record<ListingMove, { from: ListingStatus[]; to: ListingStatus; decision: string }> = {
  submit: { from: ["draft", "sent_back", "inactive"], to: "pending", decision: "submitted" },
  approve: { from: ["pending"], to: "live", decision: "approved" },
  send_back: { from: ["pending", "live"], to: "sent_back", decision: "sent_back" },
  deactivate: { from: ["pending", "live"], to: "inactive", decision: "deactivated" },
  price_change: { from: ["live"], to: "pending", decision: "price_change" },
  // The seller changed a live product's name, description or category (#28)
  edited: { from: ["live"], to: "pending", decision: "edited" },
}

const WORDS: Record<ListingStatus, string> = {
  draft: "a draft",
  pending: "waiting for review",
  live: "live",
  sent_back: "sent back",
  inactive: "inactive",
}

/** Throws NOT_ALLOWED for a move lifecycles §10 doesn't allow. */
export function planMove(from: ListingStatus, move: ListingMove) {
  const rule = MOVES[move]
  if (!rule.from.includes(from)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This product is ${WORDS[from]}, so it can't be ${verb(move)} now.`)
  }
  return rule as { to: ListingStatus; decision: "submitted" | "approved" | "sent_back" | "deactivated" | "price_change" | "edited" }
}

function verb(move: ListingMove) {
  return { submit: "sent for review", approve: "approved", send_back: "sent back", deactivate: "deactivated", price_change: "re-reviewed", edited: "re-reviewed" }[move]
}

/** A price change bigger than this (either way) sends a live product back to review. */
export const PRICE_CHANGE_LIMIT = 0.3

export type PriceSnapshot = Record<string, Record<string, number>>

type PriceRow = { amount: number | string; currency_code: string; price_list_id?: string | null; rules_count?: number | null }
type VariantPrices = { id: string; prices?: (PriceRow | null)[] | null }

/**
 * The seller's own price: not part of a price list (sales are run by the
 * admin as price lists, #31) and without rules (region or quantity tiers).
 */
export const isBasePrice = (p: PriceRow | null | undefined): p is PriceRow => !!p && !p.price_list_id && !p.rules_count

/** Fields to ask Query for when reading base prices. */
export const BASE_PRICE_FIELDS = ["variants.prices.amount", "variants.prices.currency_code", "variants.prices.price_list_id", "variants.prices.rules_count"]

export function priceSnapshot(variants: (VariantPrices | null)[] | null | undefined): PriceSnapshot {
  const snap: PriceSnapshot = {}
  for (const v of variants ?? []) {
    if (!v) continue
    snap[v.id] = {}
    for (const p of v.prices ?? []) {
      if (isBasePrice(p)) snap[v.id][p.currency_code] = Number(p.amount)
    }
  }
  return snap
}

/** True when any price moved more than 30% from the approved one. New variants or currencies count as changed. */
export function priceChangedTooMuch(approved: PriceSnapshot | null | undefined, now: PriceSnapshot): boolean {
  if (!approved) return false
  for (const [variant, prices] of Object.entries(now)) {
    for (const [currency, amount] of Object.entries(prices)) {
      const before = approved[variant]?.[currency]
      if (before === undefined) return true
      if (before === 0) {
        if (amount !== 0) return true
        continue
      }
      if (Math.abs(amount - before) / before > PRICE_CHANGE_LIMIT) return true
    }
  }
  return false
}
