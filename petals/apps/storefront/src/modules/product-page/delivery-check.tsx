"use client"

import { FormEvent, useEffect, useState, useTransition } from "react"
import { checkDelivery, type DeliveryCheck as Result } from "@lib/data/delivery"
import { Button, Icon, useOnline } from "@modules/ui"

/*
 * "Check delivery" on the product page (#150, design canvas "Product"):
 * a PIN code box under "Why Mike picked it". Says when it can arrive, or
 * that we don't deliver there yet. The last PIN code is kept on this device.
 */

const KEY = "sbm_pincode"
const PIN = /^[1-8]\d{5}$/

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })

export function arrivalText(from: string, to: string) {
  if (from === to) return `Arrives by ${weekday(to)}`
  const [fy, fm] = from.split("-")
  const [ty, tm] = to.split("-")
  // Same month: "Arrives 24–29 Dec"; else "Arrives 30 Dec – 2 Jan".
  if (fy === ty && fm === tm) return `Arrives ${Number(from.slice(8))}–${day(to)}`
  return `Arrives ${day(from)} – ${day(to)}`
}

export function DeliveryCheck({ productId }: { productId: string }) {
  const online = useOnline()
  const [pin, setPin] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<(Result & { ok: true }) | null>(null)
  const [checked, setChecked] = useState("")
  const [pending, start] = useTransition()

  const run = (value: string) => {
    if (!PIN.test(value)) {
      setResult(null)
      setError("Enter a 6-digit PIN code.")
      return
    }
    setError(null)
    start(async () => {
      const r = await checkDelivery(productId, value)
      if (!r.ok) {
        setResult(null)
        setError(r.message)
        return
      }
      setResult(r)
      setChecked(value)
      try {
        localStorage.setItem(KEY, value)
      } catch {
        // Private mode: nothing to remember.
      }
    })
  }

  useEffect(() => {
    let saved: string | null = null
    try {
      saved = localStorage.getItem(KEY)
    } catch {
      saved = null
    }
    if (saved && PIN.test(saved)) {
      setPin(saved)
      run(saved)
    }
    // Only on first load, for this product.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!online) {
      setError("You're offline. Check your connection and try again.")
      return
    }
    run(pin.trim())
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2" aria-label="Check delivery">
      <label htmlFor="delivery-pin" className="text-label uppercase text-ink-muted">
        Check delivery
      </label>
      <div className="flex gap-2">
        <div className={`flex h-11 min-w-0 flex-1 items-center rounded-sm border bg-surface-0 focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 ${error ? "border-error focus-within:outline-error" : "border-line-strong focus-within:border-ink focus-within:outline-ink"}`}>
          <input
            id="delivery-pin"
            name="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            placeholder="Pincode"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
              if (error) setError(null)
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "delivery-pin-error" : result ? "delivery-pin-result" : undefined}
            className="h-full w-full bg-transparent px-3.5 text-body text-ink outline-none placeholder:text-ink-muted"
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending} className="!min-h-11 !px-5">
          {pending ? "Checking…" : "Check"}
        </Button>
      </div>
      <div aria-live="polite">
        {error && (
          <p id="delivery-pin-error" className="flex items-start gap-1 text-body-s text-error">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}
        {!error && result && (
          <p id="delivery-pin-result" className="flex items-start gap-2 text-body-s">
            <Icon name={result.deliverable ? "check" : "alert"} size={16} className="mt-0.5 shrink-0" />
            <span>
              {result.deliverable ? (
                <>
                  {arrivalText(result.arrives_from, result.arrives_to)} to {checked}.
                </>
              ) : (
                <>We don&apos;t deliver to {checked} yet.</>
              )}
            </span>
          </p>
        )}
      </div>
    </form>
  )
}
