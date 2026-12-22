"use client"

import { FormEvent, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { HttpTypes } from "@medusajs/types"
import { changeBagCoupon } from "@lib/data/cart"
import { buttonClasses, useOnline } from "@modules/ui"

/** Coupon code in the bag summary (#171, design canvas "Bag"). */
export function BagCoupon({ cart }: { cart: HttpTypes.StoreCart }) {
  const router = useRouter()
  const online = useOnline()
  const [code, setCode] = useState("")
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const applied = (cart.promotions ?? []).map((p) => p.code).filter((c): c is string => !!c)

  const run = (value: string, apply: boolean) => {
    if (!online) return setError("You're offline. Check your connection and try again.")
    setError(undefined)
    start(async () => {
      const r = await changeBagCoupon(value, apply, applied)
      if (!r.ok) return setError(r.message)
      setCode("")
      router.refresh()
    })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return setError("Enter a coupon code.")
    run(code, true)
  }

  return (
    <div className="flex flex-col gap-2">
      {applied.map((c) => (
        <p key={c} className="m-0 flex items-center justify-between gap-3 text-[13px] leading-5" data-testid="applied-coupon">
          <span>
            Coupon <span className="font-medium">{c}</span> applied
          </span>
          <button type="button" disabled={pending} onClick={() => run(c, false)} className="min-h-10 font-medium underline disabled:text-ink-muted">
            Remove<span className="sr-only"> coupon {c}</span>
          </button>
        </p>
      ))}
      <form onSubmit={submit} className="flex gap-2" noValidate>
        <label htmlFor="bag-coupon" className="sr-only">
          Coupon code
        </label>
        <input
          id="bag-coupon"
          placeholder="Coupon code"
          autoComplete="off"
          maxLength={40}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? "bag-coupon-error" : undefined}
          className="h-11 min-w-0 flex-1 rounded-sm border border-line-strong bg-surface-0 px-3 text-[14px] text-ink"
          data-testid="coupon-input"
        />
        <button type="submit" disabled={pending} className={buttonClasses("outline", { className: "!min-h-11 !px-4" })}>
          {pending ? "Applying…" : "Apply"}
        </button>
      </form>
      {error && (
        <p id="bag-coupon-error" role="alert" className="m-0 text-[12px] leading-4 text-error">
          {error}
        </p>
      )}
    </div>
  )
}
