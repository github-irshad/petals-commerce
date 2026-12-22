import type { ReactNode } from "react"
import type { HttpTypes } from "@medusajs/types"
import type { BagDelivery } from "@lib/data/delivery"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { arrivalText } from "@modules/product-page/delivery-check"
import { STATES } from "@lib/seller/rules"
import { OrderSummaryAside, OrderSummaryToggle } from "./order-summary"
import { STEPS, STEP_TITLES, type Step } from "./steps"

/*
 * Checkout (#173–#176, design canvas "Checkout"): the four steps as one
 * column of sections. Done steps show a summary and "Change" (contact and
 * address only); the open step shows its form; later steps are greyed.
 */

/** "+91 98470 12345" (server-safe; the account nav's helper is a client module). */
const formatMobile = (phone?: string | null) => {
  const d = (phone ?? "").replace(/\D/g, "").slice(-10)
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : phone ?? ""
}

const STATE_NAMES: Record<string, string> = Object.fromEntries(STATES)

function addressText(a: HttpTypes.StoreCartAddress | null | undefined) {
  if (!a) return ""
  const name = [a.first_name, a.last_name].filter(Boolean).join(" ")
  return `${name}${a.phone ? ` · ${formatMobile(a.phone)}` : ""}\n${a.address_1}${a.address_2 ? `, ${a.address_2}` : ""}\n${a.city}, ${STATE_NAMES[a.province ?? ""] ?? a.province ?? ""} ${a.postal_code}`
}

function deliveryText(d: BagDelivery | null) {
  if (!d?.deliverable) return ""
  const n = d.packages.length
  const last = d.packages.reduce((max, p) => (p.deliverable && p.arrives_to > max ? p.arrives_to : max), "")
  const first = d.packages.reduce((min, p) => (p.deliverable && (!min || p.arrives_from < min) ? p.arrives_from : min), "")
  return `${n} ${n === 1 ? "package" : "packages"} · ${first && last ? arrivalText(first, last).replace(/^Arrives/, "arrives") : ""}`
}

export function CheckoutPage({
  cart,
  customer,
  delivery,
  current,
  shown,
  bodies,
}: {
  cart: HttpTypes.StoreCart
  customer: HttpTypes.StoreCustomer | null
  delivery: BagDelivery | null
  current: Step
  shown: Step
  bodies: Partial<Record<Step, ReactNode>>
}) {
  const reached = STEPS.indexOf(current)
  const open = STEPS.indexOf(shown)
  const summaries: Record<Step, string> = {
    contact: customer?.phone ? `${formatMobile(customer.phone)} · verified` : "Signed in",
    address: addressText(cart.shipping_address),
    delivery: deliveryText(delivery),
    payment: "",
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-8 pt-5 sm:px-8 sm:pb-12 sm:pt-7 lg:px-12 lg:pb-24 lg:pt-10">
      <OrderSummaryToggle cart={cart} delivery={delivery} />
      <h1 className="mb-6 mt-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">Checkout</h1>
      <div className="flex items-start gap-12">
        <ol className="m-0 flex min-w-0 flex-1 list-none flex-col border-t border-ink p-0">
          {STEPS.map((step, i) => {
            const done = i < open && i < reached
            const isOpen = i === open
            const active = done || isOpen
            // The number is the account itself; only the address can be changed here.
            const canChange = done && step === "address"
            return (
              <li key={step} className="border-b border-line py-5" aria-current={isOpen ? "step" : undefined} data-testid={`checkout-step-${step}`}>
                <section aria-labelledby={`step-${step}`}>
                  <div className="flex items-center justify-between gap-3">
                    <h2 id={`step-${step}`} className={`m-0 flex items-center gap-3 text-[13px] font-semibold uppercase leading-5 tracking-[0.12em] ${active ? "text-ink" : "text-ink-muted"}`}>
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-full border text-[12px] tracking-normal ${done ? "border-ink bg-ink text-surface-100" : active ? "border-ink" : "border-ink-muted"}`}
                      >
                        {done ? "✓" : i + 1}
                      </span>
                      {STEP_TITLES[step]}
                      {done && <span className="sr-only">, done</span>}
                    </h2>
                    {canChange && (
                      <LocalizedClientLink href={`/checkout?step=${step}`} className="min-h-11 content-center text-[13px] font-medium leading-5 underline" aria-label={`Change ${STEP_TITLES[step].toLowerCase()}`}>
                        Change
                      </LocalizedClientLink>
                    )}
                  </div>
                  {done && summaries[step] && <p className="mb-0 ml-[38px] mt-2 whitespace-pre-line text-[14px] leading-[22px] text-ink-muted">{summaries[step]}</p>}
                  {isOpen && <div>{bodies[step]}</div>}
                </section>
              </li>
            )
          })}
        </ol>
        <OrderSummaryAside cart={cart} delivery={delivery} />
      </div>
    </div>
  )
}
