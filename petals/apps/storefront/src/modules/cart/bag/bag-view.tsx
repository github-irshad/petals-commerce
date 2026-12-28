"use client"

import { bagItems } from "@lib/util/bag-items"
import { EarlierChargeLines } from "@modules/cart/components/packages/earlier-charge-lines"
import { FormEvent, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { HttpTypes } from "@medusajs/types"
import { getBagDelivery, type BagDelivery, type BagPackage } from "@lib/data/delivery"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { arrivalText, awayText } from "@lib/util/arrival"
import { DeliveryLines, PackagesNote } from "@modules/cart/components/packages/delivery-lines"
import { buttonClasses, CapsLabel, formatInr, useOnline } from "@modules/ui"
import { BagLine } from "./bag-line"
import { BagCoupon } from "./bag-coupon"

/*
 * The bag (#171, design canvas "Bag"): items grouped into one package per
 * seller (#88), an order summary with a delivery line per package, and
 * Checkout (sticky at the bottom on phones and tablets). Before there is an
 * address, the PIN code checked on a product page (kept on this device)
 * previews delivery charges and dates; checkout uses the address.
 */

const PIN_KEY = "sbm_pincode"
const PIN = /^[1-8]\d{5}$/

function checkoutStep(cart: HttpTypes.StoreCart) {
  if (!cart.shipping_address?.address_1 || !cart.email) return "address"
  if (!cart.shipping_methods?.length) return "delivery"
  return "payment"
}

type Group = { title: string; meta: string; items: HttpTypes.StoreCartLineItem[]; pkg: BagPackage | null }

function groupsFor(items: HttpTypes.StoreCartLineItem[], delivery: BagDelivery | null): Group[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const used = new Set<string>()
  const packages = delivery?.packages ?? []
  const groups: Group[] = packages.map((p, i) => {
    const lines = p.line_item_ids.map((id) => byId.get(id)).filter((x): x is HttpTypes.StoreCartLineItem => !!x)
    lines.forEach((l) => used.add(l.id))
    const seller = p.seller_name ? `Sold by ${p.seller_name}${p.seller_city ? `, ${p.seller_city}` : ""}` : "Sold by a verified seller"
    const meta = p.deliverable
      ? arrivalText(p.arrives_from, p.arrives_to)
      : p.reason === "no_address"
        ? "Add your PIN code to see delivery dates"
        : p.reason === "seller_away"
          ? awayText(p.back_on)
        : p.reason === "too_heavy"
          ? "Too heavy for us to ship"
          : "We don't deliver to this PIN code yet"
    return { title: packages.length > 1 ? `Package ${i + 1} · ${seller}` : seller, meta, items: lines, pkg: p }
  })
  const rest = items.filter((i) => !used.has(i.id))
  if (rest.length) groups.push({ title: groups.length ? `Package ${groups.length + 1}` : "Your items", meta: "", items: rest, pkg: null })
  return groups.filter((g) => g.items.length)
}

export function BagView({
  cart,
  initialDelivery,
  returnWindowDays,
}: {
  cart: HttpTypes.StoreCart
  initialDelivery: BagDelivery | null
  returnWindowDays: number | null
}) {
  const online = useOnline()
  const items = useMemo(
    () => bagItems(cart).sort((a, b) => ((a.created_at ?? "") > (b.created_at ?? "") ? 1 : -1)),
    [cart]
  )
  const hasAddress = !!cart.shipping_address?.postal_code
  const [delivery, setDelivery] = useState<BagDelivery | null>(initialDelivery)
  const [pin, setPin] = useState("")
  const [pinError, setPinError] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [pending, start] = useTransition()
  // Changes when lines or quantities change, so the quote is fetched again.
  const signature = items.map((i) => `${i.id}:${i.quantity}`).join(",")
  const first = useRef(true)

  const load = (value?: string) =>
    start(async () => {
      const next = await getBagDelivery(cart.id, hasAddress ? undefined : value)
      if (next) setDelivery(next)
      else if (value) setPinError("We couldn't check delivery right now. Please try again.")
    })

  useEffect(() => {
    let saved: string | null = null
    if (!hasAddress) {
      try {
        saved = localStorage.getItem(PIN_KEY)
      } catch {
        saved = null
      }
    }
    const firstRun = first.current
    first.current = false
    if (saved && PIN.test(saved)) {
      if (firstRun) setPin(saved)
      load(saved)
    } else if (!firstRun) {
      // The server already sent the quote for the first render.
      load()
    }
    // Re-quote when the bag changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, hasAddress])

  const submitPin = (e: FormEvent) => {
    e.preventDefault()
    const value = pin.trim()
    if (!PIN.test(value)) return setPinError("Enter a 6-digit PIN code.")
    if (!online) return setPinError("You're offline. Check your connection and try again.")
    setPinError(undefined)
    try {
      localStorage.setItem(PIN_KEY, value)
    } catch {
      // Private mode: nothing to remember.
    }
    setEditing(false)
    load(value)
  }

  const groups = groupsFor(items, delivery)
  const lineInfo = new Map((delivery?.packages ?? []).flatMap((p) => p.lines.map((l) => [l.line_item_id, l] as const)))
  const units = items.reduce((n, i) => n + Number(i.quantity), 0)
  const itemsAmount = items.reduce((n, i) => n + Number(i.unit_price ?? 0) * Number(i.quantity), 0)
  const discount = Number(cart.discount_total ?? 0)
  const deliveryAmount = cart.shipping_methods?.length ? 0 : delivery?.deliverable ? delivery.total : 0
  const total = Number(cart.total ?? 0) + deliveryAmount
  const blocked = delivery?.reason === "not_serviced" || delivery?.reason === "too_heavy" || delivery?.reason === "seller_away"
  const href = `/checkout?step=${checkoutStep(cart)}`
  const shownPin = delivery?.pincode ?? null

  const checkout = blocked ? (
    <span className={buttonClasses("primary", { fullWidth: true, className: "min-h-[52px]" })} aria-disabled="true" role="link">
      Checkout
    </span>
  ) : (
    <LocalizedClientLink href={href} className={buttonClasses("primary", { fullWidth: true, className: "min-h-[52px]" })} data-testid="checkout-button">
      Checkout
    </LocalizedClientLink>
  )

  return (
    <>
      <div className="flex flex-col items-start gap-8 lg:flex-row lg:gap-12">
        <section aria-label="Items" className="flex w-full min-w-0 flex-1 flex-col gap-8">
          <PackagesNote count={groups.length} />
          {groups.map((g, i) => (
            <div key={g.items[0].id ?? i} className="border-t border-ink" data-testid="bag-package">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1.5 border-b border-line py-3.5">
                <CapsLabel className="m-0 text-ink">{g.title}</CapsLabel>
                {g.meta && (
                  <p className="m-0 text-[13px] leading-[18px] text-ink-muted" aria-live="polite">
                    {g.meta}
                  </p>
                )}
              </div>
              {g.items.map((item) => {
                const info = lineInfo.get(item.id)
                return <BagLine key={item.id} item={item} brand={info?.brand ?? null} returnable={info?.returnable ?? true} returnWindowDays={returnWindowDays} />
              })}
            </div>
          ))}
        </section>

        <aside aria-label="Order summary" className="flex w-full flex-col gap-4 bg-surface-200 px-4 py-5 sm:p-7 lg:sticky lg:top-6 lg:w-[380px] lg:shrink-0">
          <h2 className="m-0 font-display text-[28px] font-semibold leading-[34px]">Order summary</h2>
          <div className="flex flex-col gap-2.5 text-[14px] leading-5" aria-busy={pending}>
            <div className="flex justify-between gap-3">
              <span>Items ({units})</span>
              <span className="tabular-nums" data-testid="cart-subtotal">{formatInr(itemsAmount)}</span>
            </div>
            <DeliveryLines delivery={delivery} />
            <EarlierChargeLines cart={cart} />
            {discount > 0 && (
              <div className="flex justify-between gap-3 text-success">
                <span>Discount</span>
                <span className="tabular-nums" data-testid="cart-discount">− {formatInr(discount)}</span>
              </div>
            )}
          </div>

          {!hasAddress && (
            <div className="text-[13px] leading-5">
              {shownPin && !editing ? (
                <p className="m-0 text-ink-muted">
                  Delivery to {shownPin} ·{" "}
                  <button type="button" className="font-medium text-ink underline" onClick={() => setEditing(true)}>
                    Change
                  </button>
                </p>
              ) : (
                <form onSubmit={submitPin} className="flex flex-col gap-1.5" noValidate>
                  <label htmlFor="bag-pin" className="text-ink-muted">
                    PIN code for delivery charges and dates
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="bag-pin"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                      aria-invalid={!!pinError}
                      aria-describedby={pinError ? "bag-pin-error" : undefined}
                      className="h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-surface-0 px-3 text-[14px] text-ink"
                      data-testid="bag-pincode"
                    />
                    <button type="submit" disabled={pending} className={buttonClasses("outline", { className: "!min-h-11 !px-4" })}>
                      {pending ? "Checking…" : "Check"}
                    </button>
                  </div>
                  {pinError && (
                    <p id="bag-pin-error" role="alert" className="m-0 text-[12px] leading-4 text-error">
                      {pinError}
                    </p>
                  )}
                </form>
              )}
            </div>
          )}

          <BagCoupon cart={cart} />

          <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3.5">
            <span className="text-[15px] font-semibold">Total</span>
            <span className="text-[22px] font-medium leading-7 tabular-nums" data-testid="cart-total">{formatInr(total)}</span>
          </div>
          <p className="-mt-2 mb-0 text-[12px] leading-[18px] text-ink-muted">
            {delivery?.deliverable || cart.shipping_methods?.length ? "Includes GST and delivery." : "Includes GST. Delivery is added once we know your PIN code."}
          </p>
          {blocked && (
            <p role="alert" className="m-0 text-[13px] leading-5 text-error">
              {delivery?.reason === "seller_away"
                ? "A seller in your bag isn't taking orders right now. Remove their items to check out the rest."
                : delivery?.reason === "too_heavy"
                ? "One package is too heavy for us to ship. Remove an item to check out."
                : "We don't deliver to this PIN code yet. Try another address at checkout."}
            </p>
          )}
          <div className="hidden lg:block">{checkout}</div>
          <div className="flex flex-col gap-2 pt-1 text-[13px] leading-5">
            <p className="m-0 flex items-center gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
              <span>Secure payment: UPI, cards and net banking</span>
            </p>
            <p className="m-0 flex items-center gap-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M5 12l4 4 10-10" />
              </svg>
              <span>Verified sellers, GST invoice with every order</span>
            </p>
          </div>
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-8 flex items-center gap-4 border-t border-line bg-surface-100 px-4 pb-4 pt-3 sm:-mx-8 sm:px-8 lg:hidden">
        <div className="shrink-0">
          <p className="m-0 text-[12px] leading-4 text-ink-muted">Total · {units} {units === 1 ? "item" : "items"}</p>
          <p className="m-0 text-[17px] font-medium leading-6 tabular-nums">{formatInr(total)}</p>
        </div>
        <div className="flex-1">{checkout}</div>
      </div>
    </>
  )
}
