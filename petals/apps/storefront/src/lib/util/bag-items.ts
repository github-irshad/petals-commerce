import type { HttpTypes } from "@medusajs/types"

/*
 * A bag can carry the courier cost of an earlier order the shopper refused
 * (#271). The backend puts it there as a line without a product, marked in its
 * metadata. It is shown as its own row in the totals, never as an item.
 */
type Line = { metadata?: Record<string, unknown> | null }
const isEarlierCharge = (i: Line) => !!i.metadata?.sbm_refusal_charge

export const bagItems = (cart: Pick<HttpTypes.StoreCart, "items"> | null | undefined) => (cart?.items ?? []).filter((i) => !isEarlierCharge(i))
export const earlierCharges = (cart: Pick<HttpTypes.StoreCart, "items"> | null | undefined) => (cart?.items ?? []).filter(isEarlierCharge)
