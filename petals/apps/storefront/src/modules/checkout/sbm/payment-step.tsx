"use client"

import { ReactNode, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { choosePaymentMethod, placeMyOrder, startPayment, type CodOption } from "@lib/data/checkout"
import type { RefundTerms } from "@lib/data/brand-config"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, formatInr, useOnline } from "@modules/ui"

/*
 * Checkout step 4, payment (#176, design canvas "Checkout"): UPI, card and
 * net banking through Razorpay's own window (card details never reach us),
 * and cash on delivery when the bag allows it (#89: with its fee, or "Not
 * available for this order" and why). Choosing COD asks the backend to put
 * the bag on COD, which adds the fee to delivery; choosing an online method
 * takes it off again. Pressing Pay asks our
 * backend for a Razorpay order for the bag's current total; when Razorpay
 * says it's paid, the backend checks with Razorpay before the order is
 * placed (#41, #42). The browser callback is never taken as proof.
 */

type Method = "upi" | "card" | "netbanking" | "test" | "cod"

type RazorpayHandle = { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void }
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayHandle
declare global {
  interface Window {
    Razorpay?: RazorpayCtor
  }
}

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js"

function loadCheckout(): Promise<RazorpayCtor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`)
    const s = existing ?? document.createElement("script")
    s.addEventListener("load", () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("no Razorpay"))))
    s.addEventListener("error", () => reject(new Error("Razorpay didn't load")))
    if (!existing) {
      s.src = SCRIPT
      s.async = true
      document.body.appendChild(s)
    }
  })
}

const ONLINE: { id: Exclude<Method, "test">; name: string; sub: string; detail: string }[] = [
  { id: "upi", name: "UPI", sub: "Google Pay, PhonePe, Paytm or any UPI app", detail: "On the next screen, pick your UPI app or scan the QR code. Payments are handled by Razorpay." },
  { id: "card", name: "Credit or debit card", sub: "Visa, Mastercard, RuPay", detail: "You enter card details on Razorpay's secure form. We never see or store your card number." },
  { id: "netbanking", name: "Net banking", sub: "All major Indian banks", detail: "You'll be taken to your bank's site to approve the payment." },
]

export function PaymentStep({
  total,
  onlineAvailable,
  testAvailable,
  prefill,
  billing,
  cod,
  refundTerms,
}: {
  refundTerms: RefundTerms | null
  billing?: ReactNode
  cod: CodOption | null
  total: number
  onlineAvailable: boolean
  testAvailable: boolean
  prefill: { name?: string; contact?: string; email?: string }
}) {
  const router = useRouter()
  const online = useOnline()
  const { countryCode } = useParams<{ countryCode: string }>()
  const codOn = !!cod?.available
  const [method, setMethodState] = useState<Method | null>(cod?.selected && codOn ? "cod" : onlineAvailable ? "upi" : testAvailable ? "test" : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  // Razorpay may take a moment to confirm: try placing the order a few times (one order per bag).
  const place = async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const r = await placeMyOrder()
      if (r.ok) {
        router.push(`/${countryCode}/order/${r.order_id}/confirmed`)
        return
      }
      if (!r.retry) {
        setError(r.message)
        setBusy(false)
        return
      }
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)))
    }
    setError("We're still confirming your payment. If money left your account, your order will appear under Account → Orders in a few minutes. Please don't pay again.")
    setBusy(false)
  }

  // Moving to or from cash on delivery changes the delivery charge (the COD fee): the backend sets it, then the summary refreshes.
  const setMethod = async (next: Method) => {
    const wasCod = method === "cod"
    setMethodState(next)
    setError(undefined)
    if ((next === "cod") === wasCod) return
    if (!online) return setError("You're offline. Check your connection and try again.")
    setBusy(true)
    const r = await choosePaymentMethod(next === "cod" ? "cod" : "online")
    setBusy(false)
    if (!r.ok) {
      setError(r.message)
      if (next === "cod") setMethodState(onlineAvailable ? "upi" : testAvailable ? "test" : null)
    }
    router.refresh()
  }

  const pay = async () => {
    if (!method) return setError("Choose how you'd like to pay.")
    if (!online) return setError("You're offline. Check your connection and try again.")
    setError(undefined)
    setBusy(true)
    if (method === "cod") {
      // Checked again on the server with today's bag; the order is placed with nothing to pay now.
      const r = await choosePaymentMethod("cod")
      if (!r.ok) {
        setError(r.message)
        setBusy(false)
        router.refresh()
        return
      }
      return place()
    }
    const start = await startPayment(method === "test" ? "test" : "razorpay")
    if (!start.ok) {
      if (start.placed_order_id) return router.push(`/${countryCode}/order/${start.placed_order_id}/confirmed`)
      setError(start.message)
      setBusy(false)
      router.refresh()
      return
    }
    if (start.kind === "test") return place()
    try {
      const Razorpay = await loadCheckout()
      const rzp = new Razorpay({
        key: start.key_id,
        order_id: start.razorpay_order_id,
        amount: start.amount,
        currency: start.currency,
        name: "Selected by Mike",
        description: "Your order",
        prefill: { ...prefill, method },
        theme: { color: "#1A1714" },
        handler: () => void place(),
        modal: { ondismiss: () => setBusy(false) },
      })
      rzp.on("payment.failed", (r) => {
        // Razorpay's reason comes with or without a full stop.
        const why = r?.error?.description?.trim().replace(/[.\s]+$/, "")
        setError(why ? `Payment didn't go through: ${why}. You can try again.` : "Payment didn't go through. You can try again.")
        setBusy(false)
      })
      rzp.open()
    } catch {
      setError("We couldn't open the payment window. Check your connection and try again.")
      setBusy(false)
    }
  }

  const label = busy ? "Processing…" : method === "cod" ? `Place order ${formatInr(total)}` : `Pay ${formatInr(total)}`
  const payButton = (
    <button type="button" onClick={pay} disabled={busy || !method} className={buttonClasses("primary", { className: "min-h-[52px] w-full sm:w-auto sm:px-10" })} data-testid="pay-button">
      {label}
    </button>
  )

  return (
    <div className="flex flex-col gap-2.5">
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0" data-testid="payment-methods">
        <legend className="sr-only">Payment method</legend>
        {ONLINE.map((m) => {
          const on = method === m.id
          const off = !onlineAvailable
          return (
            <label key={m.id} className={`flex cursor-pointer flex-col border ${on ? "border-ink bg-surface-0" : off ? "border-line bg-surface-200 text-ink-muted" : "border-line bg-surface-0"}`}>
              <span className="flex items-center gap-3 p-4">
                <input type="radio" name="payment-method" value={m.id} checked={on} disabled={off || busy} onChange={() => void setMethod(m.id)} className="h-[18px] w-[18px] shrink-0 accent-ink" />
                <span className="flex flex-col text-[14px] leading-[22px]">
                  <span className="font-semibold">{m.name}</span>
                  <span className="text-[13px] text-ink-muted">{off ? "Online payment isn't set up yet" : m.sub}</span>
                </span>
              </span>
              {on && <span className="px-4 pb-4 pl-[46px] text-[13px] leading-5 text-ink-muted">{m.detail}</span>}
            </label>
          )
        })}
        {codOn ? (
          <label className={`flex cursor-pointer flex-col border ${method === "cod" ? "border-ink bg-surface-0" : "border-line bg-surface-0"}`} data-testid="cod-method">
            <span className="flex items-center gap-3 p-4">
              <input type="radio" name="payment-method" value="cod" checked={method === "cod"} disabled={busy} onChange={() => void setMethod("cod")} className="h-[18px] w-[18px] shrink-0 accent-ink" />
              <span className="flex flex-col text-[14px] leading-[22px]">
                <span className="font-semibold">Cash on delivery</span>
                <span className="text-[13px] text-ink-muted">{formatInr(cod!.fee)} fee · pay when it arrives</span>
              </span>
            </span>
            {method === "cod" && (
              <span className="px-4 pb-4 pl-[46px] text-[13px] leading-5 text-ink-muted">
                Pay in cash or by UPI to the courier. Each seller&apos;s package is paid for when it arrives. The {formatInr(cod!.fee)} fee is added to delivery.
              </span>
            )}
          </label>
        ) : (
          <div className="flex flex-col border border-line bg-surface-200 text-ink-muted" aria-disabled="true" data-testid="cod-method">
            <span className="flex items-center gap-3 p-4">
              <span aria-hidden="true" className="h-[18px] w-[18px] shrink-0 rounded-full border border-line-strong" />
              <span className="flex flex-col text-[14px] leading-[22px]">
                <span className="font-semibold">Cash on delivery</span>
                <span className="text-[13px]">Not available for this order</span>
              </span>
            </span>
            <span className="flex flex-col gap-1 px-4 pb-4 pl-[46px] text-[13px] leading-5" data-testid="cod-reasons">
              {(cod?.reasons.length ? cod.reasons.map((r) => r.message) : ["Please pay online for this order."]).map((m) => (
                <span key={m}>{m}</span>
              ))}
            </span>
          </div>
        )}
        {testAvailable && (
          <label className={`flex cursor-pointer flex-col border border-dashed ${method === "test" ? "border-ink" : "border-line-strong"} bg-surface-0`}>
            <span className="flex items-center gap-3 p-4">
              <input type="radio" name="payment-method" value="test" checked={method === "test"} disabled={busy} onChange={() => void setMethod("test")} className="h-[18px] w-[18px] shrink-0 accent-ink" />
              <span className="flex flex-col text-[14px] leading-[22px]">
                <span className="font-semibold">Test payment (development only)</span>
                <span className="text-[13px] text-ink-muted">Places the order without taking money. Never offered on the live store.</span>
              </span>
            </span>
          </label>
        )}
      </fieldset>

      {billing && <div className="pt-2">{billing}</div>}

      {!onlineAvailable && !testAvailable && (
        <p role="alert" className="m-0 text-[13px] leading-5 text-error">
          Online payment isn&apos;t available right now. Please try again shortly.
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-[13px] leading-5 text-error" data-testid="payment-error">
          {error}
        </p>
      )}

      {refundTerms?.return_changed_mind && (
        <div className="flex flex-col gap-1 border border-line bg-surface-0 p-4 text-[13px] leading-5" data-testid="refund-terms">
          <p className="m-0 font-semibold">If you change your mind</p>
          <p className="m-0 text-ink-muted">Cancel before it ships and you get everything back. After that, returning it without a problem: {refundTerms.return_changed_mind}</p>
          {method !== "cod" && refundTerms.refused_prepaid && <p className="m-0 text-ink-muted">Refusing it at the door: {refundTerms.refused_prepaid}</p>}
          <LocalizedClientLink href="/returns" className="self-start text-ink underline">Return policy</LocalizedClientLink>
        </div>
      )}
      {/* Before the shopper agrees to a cash on delivery order: what refusing it costs (#271) */}
      {method === "cod" && refundTerms?.refused_cod && (
        <p className="m-0 border border-line bg-surface-0 p-4 text-[13px] leading-5" data-testid="refused-cod-terms">
          <span className="font-semibold">If you refuse the parcel at the door:</span> <span className="text-ink-muted">{refundTerms.refused_cod}</span>
        </p>
      )}
      <div className="mt-2 hidden lg:block">{payButton}</div>
      <p className="m-0 text-[12px] leading-[18px] text-ink-muted">
        By placing this order you agree to the{" "}
        <LocalizedClientLink href="/terms" className="text-ink underline">
          Terms
        </LocalizedClientLink>{" "}
        and each seller&apos;s return policy shown on the product.
      </p>

      <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-line bg-surface-100 px-4 pb-4 pt-3 sm:-mx-8 sm:px-8 lg:hidden">{payButton}</div>
    </div>
  )
}
