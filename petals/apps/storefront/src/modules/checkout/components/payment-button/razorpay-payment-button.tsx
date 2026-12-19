"use client"

import { placeOrder } from "@lib/data/cart"
import { HttpTypes } from "@medusajs/types"
import { Button } from "@modules/common/components/ui"
import React, { useState } from "react"
import ErrorMessage from "../error-message"

/*
 * Pay with Razorpay Checkout (#41): UPI, cards and net banking in
 * Razorpay's own window, so card details never reach us. When Razorpay says
 * it's paid we ask the backend to place the order; the backend checks with
 * Razorpay itself, so this browser callback is never taken as proof.
 */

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

type SessionData = { razorpay_order_id?: string; key_id?: string; amount?: number; currency?: string }

export default function RazorpayPaymentButton({ cart, notReady, "data-testid": dataTestId }: { cart: HttpTypes.StoreCart; notReady: boolean; "data-testid"?: string }) {
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const session = cart.payment_collection?.payment_sessions?.find((s) => s.provider_id === "pp_razorpay_razorpay")
  const data = (session?.data ?? {}) as SessionData

  // Razorpay can take a moment to confirm the capture: try placing the order a few times.
  const place = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await placeOrder()
        return
      } catch (e) {
        // A successful placeOrder redirects (Next throws to navigate): let it through.
        if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
      }
    }
    setErrorMessage("We're still confirming your payment. If money left your account, your order will appear under Account → Orders in a few minutes. Don't pay again.")
    setSubmitting(false)
  }

  const pay = async () => {
    setErrorMessage(null)
    if (!data.razorpay_order_id || !data.key_id) {
      setErrorMessage("Online payment isn't ready. Go back a step and choose the payment method again.")
      return
    }
    setSubmitting(true)
    try {
      const Razorpay = await loadCheckout()
      const rzp = new Razorpay({
        key: data.key_id,
        order_id: data.razorpay_order_id,
        amount: data.amount,
        currency: data.currency ?? "INR",
        name: "Selected by Mike",
        description: "Your order",
        prefill: { email: cart.email ?? undefined, contact: cart.shipping_address?.phone ?? undefined, name: [cart.shipping_address?.first_name, cart.shipping_address?.last_name].filter(Boolean).join(" ") || undefined },
        theme: { color: "#1A1714" },
        handler: () => void place(),
        modal: { ondismiss: () => setSubmitting(false) },
      })
      rzp.on("payment.failed", (r) => {
        setErrorMessage(r?.error?.description ? `Payment didn't go through: ${r.error.description}` : "Payment didn't go through. You can try again.")
        setSubmitting(false)
      })
      rzp.open()
    } catch {
      setErrorMessage("We couldn't open the payment window. Check your connection and try again.")
      setSubmitting(false)
    }
  }

  return (
    <>
      <Button disabled={notReady || !session} isLoading={submitting} onClick={pay} size="large" data-testid={dataTestId}>
        Pay now
      </Button>
      <ErrorMessage error={errorMessage} data-testid="razorpay-payment-error-message" />
    </>
  )
}
