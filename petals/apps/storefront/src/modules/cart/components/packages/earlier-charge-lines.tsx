import type { HttpTypes } from "@medusajs/types"
import { earlierCharges } from "@lib/util/bag-items"
import { formatInr } from "@modules/ui"

/** The courier cost of an earlier order the shopper refused (#271), one row each, in the bag and checkout summaries. */
export function EarlierChargeLines({ cart }: { cart: HttpTypes.StoreCart }) {
  return earlierCharges(cart).map((c) => (
    <div key={c.id} className="flex justify-between gap-3" data-testid="earlier-charge">
      <span className="min-w-0">
        {c.title}
        <span className="block text-[12px] leading-[18px] text-ink-muted">You refused this cash on delivery order at the door, so its delivery both ways is due now.</span>
      </span>
      <span className="tabular-nums">{formatInr(Number(c.unit_price ?? 0) * Number(c.quantity))}</span>
    </div>
  ))
}
