import type { BagDelivery } from "@lib/data/delivery"
import { formatInr } from "@modules/ui"

/*
 * Delivery in the order summary, one line per seller package (#88, PRD §5
 * Delivery: the shopper pays the sum of each seller's charge). Used by the
 * bag and checkout summaries.
 */

export const packageName = (p: { seller_name: string | null }, i: number) => p.seller_name ?? `Package ${i + 1}`

export function DeliveryLines({ delivery }: { delivery: BagDelivery | null }) {
  if (!delivery || !delivery.packages.length) {
    return (
      <div className="flex justify-between gap-3 text-ink-muted">
        <span>Delivery</span>
        <span>At checkout</span>
      </div>
    )
  }
  if (delivery.reason === "not_serviced" || delivery.reason === "too_heavy" || delivery.reason === "seller_away") {
    return (
      <div className="flex justify-between gap-3 text-error" role="status">
        <span>Delivery</span>
        <span>{delivery.reason === "too_heavy" ? "Too heavy to ship" : delivery.reason === "seller_away" ? "Seller not taking orders" : "Not available here"}</span>
      </div>
    )
  }
  return (
    <>
      {delivery.packages.map((p, i) => (
        <div key={p.line_item_ids[0] ?? i} className="flex justify-between gap-3 text-ink-muted" data-testid="delivery-line">
          <span className="min-w-0 truncate">Delivery · {packageName(p, i)}</span>
          <span className="tabular-nums">{p.deliverable ? (p.amount === 0 ? "Free" : formatInr(p.amount)) : "Add PIN code"}</span>
        </div>
      ))}
      {!!delivery.cod_fee && (
        <div className="flex justify-between gap-3 text-ink-muted" data-testid="cod-fee-line">
          <span>Cash on delivery fee</span>
          <span className="tabular-nums">{formatInr(delivery.cod_fee)}</span>
        </div>
      )}
    </>
  )
}

/** "Your order comes in two packages, because each seller ships their own items." */
export function PackagesNote({ count }: { count: number }) {
  if (count < 2) return null
  const words = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
  return (
    <p className="m-0 flex items-start gap-2.5 bg-surface-200 px-4 py-3.5 text-[14px] leading-[22px]" data-testid="packages-note">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="mt-px shrink-0">
        <path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" />
      </svg>
      <span>Your order comes in {words[count] ?? count} packages, because each seller ships their own items.</span>
    </p>
  )
}
