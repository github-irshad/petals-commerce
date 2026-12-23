"use client"

import { useEffect, useId, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { cancelPackage } from "@lib/data/order-care"
import type { PackageCancel } from "@lib/data/my-orders"
import { Button, formatInr, useOnline } from "@modules/ui"

/*
 * Cancel a package (#44, lifecycles §4): straight away while it is placed,
 * "Ask to cancel" once it is packed (our team approves if the courier hasn't
 * picked it up), nothing once it has shipped. A native <dialog> asks for the
 * reason and confirms; every state (sending, offline, error, done) is shown
 * in it. Refund timing isn't promised (lifecycles §7 ⚑).
 */

const REASONS: [string, string][] = [
  ["changed_mind", "Changed my mind"],
  ["ordered_by_mistake", "Ordered by mistake"],
  ["found_cheaper", "Found it cheaper elsewhere"],
  ["delivery_too_late", "Delivery date is too late"],
  ["wrong_size_or_colour", "Chose the wrong size or colour"],
  ["other", "Something else"],
]

type Props = { orderId: string; packageId: string; title: string; cancel: PackageCancel; cod: boolean; share: number | null }

export function CancelPackage({ orderId, packageId, title, cancel, cod, share }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const router = useRouter()
  const online = useOnline()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string>()
  const [fieldError, setFieldError] = useState<string>()
  const [pending, start] = useTransition()
  const ask = cancel.option === "request"

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  if (cancel.option !== "instant" && cancel.option !== "request") return null

  const submit = () => {
    setError(undefined)
    if (!reason) return setFieldError("Choose a reason.")
    if (reason === "other" && !note.trim()) return setFieldError("Tell us a little more.")
    setFieldError(undefined)
    if (!online) return setError("You're offline. Connect to the internet and try again.")
    start(async () => {
      const r = await cancelPackage(orderId, packageId, reason, note)
      if (!r.ok) {
        setError(r.message)
        if (r.signedOut) setTimeout(() => router.refresh(), 3000)
        return
      }
      setOpen(false)
      router.refresh()
    })
  }

  const refundText = cod ? "You paid nothing yet, so there's nothing to refund." : share !== null ? `${formatInr(share)} goes back to your original payment method.` : "Your payment for this package goes back to your original payment method."

  return (
    <>
      <Button variant="outline" className="self-start" onClick={() => setOpen(true)} data-testid="cancel-package">
        {ask ? "Ask to cancel" : "Cancel package"}
        <span className="sr-only"> {title}</span>
      </Button>
      <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby={`${id}-h`} className="m-auto w-[min(480px,calc(100vw-32px))] bg-surface-100 p-6 text-ink backdrop:bg-ink/40 sm:p-8" data-testid="cancel-dialog">
        <h2 id={`${id}-h`} className="font-display text-[28px] font-semibold leading-9">
          {ask ? "Ask to cancel this package?" : "Cancel this package?"}
        </h2>
        <p className="mt-3 text-[15px] leading-6 text-ink-muted">
          {ask
            ? "The seller has already packed it. We'll cancel it if the courier hasn't picked it up yet, and let you know either way."
            : `Only this package is cancelled; anything else in your order still comes. ${refundText}`}
        </p>
        <fieldset className="mt-5 flex flex-col gap-2" aria-describedby={fieldError ? `${id}-err` : undefined}>
          <legend className="mb-2 text-label uppercase text-ink-muted">Why are you cancelling?</legend>
          {REASONS.map(([value, label]) => (
            <label key={value} className={`flex min-h-11 cursor-pointer items-center gap-3 border px-3 text-[14px] leading-5 ${reason === value ? "border-ink" : "border-line"}`}>
              <input type="radio" name={`${id}-reason`} value={value} checked={reason === value} onChange={() => setReason(value)} className="h-5 w-5 accent-ink" />
              {label}
            </label>
          ))}
        </fieldset>
        <label htmlFor={`${id}-note`} className="mt-4 block text-label uppercase text-ink-muted">
          {reason === "other" ? "Tell us more" : "Anything to add? (optional)"}
        </label>
        <textarea id={`${id}-note`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1.5 w-full rounded-sm border border-line-strong bg-surface-0 p-3 text-body outline-none focus:border-ink" />
        {fieldError && (
          <p id={`${id}-err`} className="mt-2 text-body-s text-error">
            {fieldError}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-[14px] leading-5 text-error">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <Button pending={pending} pendingLabel={ask ? "Sending…" : "Cancelling…"} onClick={submit} data-testid="confirm-cancel">
            {ask ? "Ask to cancel" : "Cancel package"}
          </Button>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Keep it
          </Button>
        </div>
      </dialog>
    </>
  )
}

/** What the shopper is told about a cancellation and its refund, or null. */
export function cancelNote(cancel: PackageCancel | null | undefined, cod: boolean): string | null {
  if (!cancel?.status) return null
  if (cancel.status === "requested") return "You asked us to cancel this package. We'll let you know once it's decided."
  if (cancel.status === "rejected") return `We couldn't cancel this package${cancel.note ? `: ${cancel.note}` : "."} You can refuse the delivery or return it after it arrives.`
  const why = cancel.reason ? ` · ${cancel.reason}` : ""
  if (cod || !cancel.refund) return `Cancelled${why}. Nothing to pay.`
  return `Cancelled${why}. ${cancel.refund.label}: ${formatInr(cancel.refund.amount)} to your original payment method.`
}
