"use client"

import { useState, useTransition } from "react"
import { useParams, useRouter } from "next/navigation"
import { chooseDelivery } from "@lib/data/checkout"
import type { BagDelivery } from "@lib/data/delivery"
import { arrivalText } from "@lib/util/arrival"
import { Button, formatInr, useOnline } from "@modules/ui"

/*
 * Checkout step 3, delivery (#175, design canvas "Checkout"): one card per
 * seller package with its arrival dates, items and delivery charge, then
 * "Continue to payment", which puts Standard delivery on the bag (priced on
 * the server from the same packages).
 */
export function DeliveryStep({ delivery, itemNames }: { delivery: BagDelivery; itemNames: Record<string, string> }) {
  const router = useRouter()
  const online = useOnline()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const n = delivery.packages.length
  const words = ["", "one", "two", "three", "four", "five"]

  const next = () => {
    if (!online) return setError("You're offline. Check your connection and try again.")
    setError(undefined)
    start(async () => {
      const r = await chooseDelivery()
      if (!r.ok) return setError(r.message)
      // The page for the next step is always loaded fresh; refreshing as well would load it twice.
      router.push(`/${countryCode}/checkout?step=payment`)
    })
  }

  return (
    <div className="flex flex-col gap-3 pt-5">
      <p className="m-0 text-[14px] leading-[22px] text-ink-muted">
        {n > 1 ? `Each seller ships separately, so your order arrives in ${words[n] ?? n} packages.` : "Your order arrives in one package."}
      </p>
      {delivery.packages.map((p, i) => {
        const seller = [p.seller_name ?? "Verified seller", p.seller_city].filter(Boolean).join(", ")
        const names = p.line_item_ids.map((id) => itemNames[id]).filter(Boolean).join(", ")
        return (
          <div key={p.line_item_ids[0] ?? i} className="flex flex-col gap-1.5 border border-line bg-surface-0 p-4" data-testid="checkout-package">
            <div className="flex flex-wrap justify-between gap-3">
              <p className="m-0 text-[14px] font-semibold leading-5">{n > 1 ? `Package ${i + 1} · ${seller}` : seller}</p>
              <p className="m-0 text-[14px] leading-5">{p.deliverable ? arrivalText(p.arrives_from, p.arrives_to) : "Not deliverable"}</p>
            </div>
            <p className="m-0 text-[13px] leading-5 text-ink-muted">
              {names}
              {p.deliverable && ` · ${p.amount === 0 ? "Free delivery" : `Delivery ${formatInr(p.amount)}`}`}
            </p>
          </div>
        )
      })}
      {error && (
        <p role="alert" className="m-0 text-[13px] leading-5 text-error">
          {error}
        </p>
      )}
      <Button type="button" onClick={next} pending={pending} pendingLabel="Adding delivery…" className="w-full self-start sm:w-auto" data-testid="continue-to-payment">
        Continue to payment
      </Button>
    </div>
  )
}
