import Image from "next/image"
import type { HttpTypes } from "@medusajs/types"
import type { BagDelivery } from "@lib/data/delivery"
import { bagItems } from "@lib/util/bag-items"
import { EarlierChargeLines } from "@modules/cart/components/packages/earlier-charge-lines"
import { DeliveryLines } from "@modules/cart/components/packages/delivery-lines"
import { formatInr } from "@modules/ui"

/** Totals shown at checkout: delivery is added from the quote until the method is on the bag. */
export function checkoutTotals(cart: HttpTypes.StoreCart, delivery: BagDelivery | null) {
  const items = bagItems(cart).reduce((n, i) => n + Number(i.unit_price ?? 0) * Number(i.quantity), 0)
  const units = bagItems(cart).reduce((n, i) => n + Number(i.quantity), 0)
  const deliveryAmount = cart.shipping_methods?.length ? 0 : delivery?.deliverable ? delivery.total : 0
  return { items, units, discount: Number(cart.discount_total ?? 0), total: Number(cart.total ?? 0) + deliveryAmount }
}

function variantText(i: HttpTypes.StoreCartLineItem) {
  const values = (i.variant?.options ?? []).map((o) => o?.value).filter(Boolean)
  return [values.length ? values.join(" · ") : i.variant_title, `Qty ${i.quantity}`].filter(Boolean).join(" · ")
}

function Lines({ cart, thumb }: { cart: HttpTypes.StoreCart; thumb: string }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {bagItems(cart).map((i) => (
        <li key={i.id} className="flex items-center gap-3">
          <span className={`relative aspect-[4/5] shrink-0 overflow-hidden bg-photo-bg ${thumb}`}>
            {i.thumbnail && <Image src={i.thumbnail} alt="" fill sizes="56px" className="object-cover" />}
          </span>
          <span className="min-w-0 flex-1 text-[13px] leading-[18px]">
            {i.product_title ?? i.title}
            <br />
            <span className="text-ink-muted">{variantText(i)}</span>
          </span>
          <span className="text-[13px] tabular-nums">{formatInr(Number(i.unit_price ?? 0) * Number(i.quantity))}</span>
        </li>
      ))}
    </ul>
  )
}

function Totals({ cart, delivery }: { cart: HttpTypes.StoreCart; delivery: BagDelivery | null }) {
  const t = checkoutTotals(cart, delivery)
  return (
    <>
      <div className="flex flex-col gap-2 border-t border-line pt-3.5 text-[14px] leading-5">
        <div className="flex justify-between">
          <span>Items</span>
          <span className="tabular-nums">{formatInr(t.items)}</span>
        </div>
        <DeliveryLines delivery={delivery} />
        <EarlierChargeLines cart={cart} />
        {t.discount > 0 && (
          <div className="flex justify-between text-success">
            <span>Discount</span>
            <span className="tabular-nums">− {formatInr(t.discount)}</span>
          </div>
        )}
      </div>
      <div className="flex items-baseline justify-between border-t border-line pt-3.5">
        <span className="font-semibold">Total</span>
        <span className="text-[22px] font-medium tabular-nums" data-testid="checkout-total">{formatInr(t.total)}</span>
      </div>
      <p className="-mt-2 mb-0 text-[12px] leading-[18px] text-ink-muted">Includes GST</p>
    </>
  )
}

/** Desktop: "In your bag" beside the steps. */
export function OrderSummaryAside({ cart, delivery }: { cart: HttpTypes.StoreCart; delivery: BagDelivery | null }) {
  return (
    <aside aria-label="Order summary" className="sticky top-6 hidden w-[360px] shrink-0 flex-col gap-4 bg-surface-200 p-7 lg:flex">
      <h2 className="m-0 font-display text-[26px] font-semibold leading-8">In your bag</h2>
      <Lines cart={cart} thumb="w-14" />
      <Totals cart={cart} delivery={delivery} />
    </aside>
  )
}

/** Phones and tablets: a fold-out summary above the steps. */
export function OrderSummaryToggle({ cart, delivery }: { cart: HttpTypes.StoreCart; delivery: BagDelivery | null }) {
  const t = checkoutTotals(cart, delivery)
  return (
    <details className="group mb-6 bg-surface-200 lg:hidden">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-4 text-[14px] font-medium leading-5 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="group-open:hidden">Show order summary ({t.units} {t.units === 1 ? "item" : "items"})</span>
          <span className="hidden group-open:inline">Hide order summary</span>
        </span>
        <span className="text-[17px] tabular-nums">{formatInr(t.total)}</span>
      </summary>
      <div className="flex flex-col gap-4 px-4 pb-4">
        <Lines cart={cart} thumb="w-12" />
        <Totals cart={cart} delivery={delivery} />
      </div>
    </details>
  )
}
