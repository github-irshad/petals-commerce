"use client"

import Image from "next/image"
import { useParams, useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, useTransition } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { acceptOrder, declineOrder, type OrderActionResult } from "@lib/seller/order-actions"

/** One order as the page prepared it: every date is already text in India time. */
export type QueueCard = {
  id: string
  head: string
  items: { id: string; text: string; sku: string | null }[]
  thumbnail: string | null
  meta: string
  pill: { text: string; tone: "strong" | "plain" | "late" } | null
  canAccept: boolean
  canDecline: boolean
  /** The pack and ship page, once accepted (#115). */
  open: { href: string; label: string; primary: boolean } | null
}

const REASONS: [string, string][] = [
  ["out_of_stock", "Out of stock"],
  ["damaged_stock", "The item is damaged"],
  ["cannot_ship_in_time", "Can't ship in time"],
  ["listing_error", "Mistake in the listing"],
  ["other", "Something else"],
]
const PILL = { strong: "bg-ink text-surface-100", plain: "bg-surface-200 text-ink", late: "bg-surface-200 text-error" }
const action = "min-h-11 flex-1 border border-ink px-4 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"

/** The seller's order cards (#113, design canvas "Seller Centre · Orders"): accept, or say you can't fulfil. */
export function OrderQueue({ orders }: { orders: QueueCard[] }) {
  const [done, setDone] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-5">
      {/* Stays on the page when the accepted card leaves the list. */}
      <p role="status" className={done ? "border border-ink bg-surface-0 px-4 py-3 text-body-s" : "sr-only"}>
        {done}
      </p>
      {orders.map((o) => (
        <Card key={o.id} o={o} onDone={setDone} />
      ))}
    </div>
  )
}

function Card({ o, onDone }: { o: QueueCard; onDone: (text: string) => void }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [pending, start] = useTransition()
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const select = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    if (declining) select.current?.focus()
  }, [declining])

  const run = (send: () => Promise<OrderActionResult>, text: string) =>
    start(async () => {
      setError(null)
      try {
        const r = await send()
        if (r.sessionExpired) return router.push(`/${countryCode}/seller/login?expired=1`)
        if (!r.ok) return setError(r.message ?? "That didn't work. Please try again.")
        onDone(text)
        router.refresh()
      } catch {
        setError("We couldn't reach the server. Check your connection and try again.")
      }
    })

  return (
    <article aria-labelledby={`${id}-h`} className="flex flex-col gap-4 border border-line bg-surface-0 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <span className="relative aspect-[4/5] w-14 shrink-0 overflow-hidden bg-surface-200">
            {o.thumbnail && <Image src={o.thumbnail} alt="" fill sizes="56px" className="object-cover" />}
          </span>
          <div className="flex min-w-0 flex-col gap-[3px]">
            <h2 id={`${id}-h`} className="text-[12px] leading-[18px] text-ink-muted">
              {o.head}
            </h2>
            <ul className="flex flex-col">
              {o.items.map((i) => (
                <li key={i.id} className="break-words text-[14px] font-semibold leading-5">
                  {i.text}
                  {i.sku && <span className="block text-[12px] font-normal leading-[18px] text-ink-muted">SKU {i.sku}</span>}
                </li>
              ))}
            </ul>
            <p className="text-[13px] leading-5 text-ink-muted">{o.meta}</p>
            {o.pill && (
              <p className={`mt-0.5 inline-flex items-center gap-1.5 self-start rounded-[2px] px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.06em] ${PILL[o.pill.tone]}`}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
                {o.pill.text}
              </p>
            )}
          </div>
        </div>
        {(o.canAccept || o.canDecline || o.open) && !declining && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {o.open && (
              <LocalizedClientLink href={o.open.href} aria-describedby={`${id}-h`} className={`${action} inline-flex items-center justify-center ${o.open.primary ? "bg-ink text-surface-100" : "bg-surface-0 text-ink"}`}>
                {o.open.label}
              </LocalizedClientLink>
            )}
            {o.canAccept && (
              <button type="button" disabled={pending} aria-describedby={`${id}-h`} onClick={() => run(() => acceptOrder(o.id), "Order accepted. Find it under To pack.")} className={`${action} bg-ink text-surface-100`}>
                {pending ? "Accepting…" : "Accept"}
              </button>
            )}
            {o.canDecline && (
              <button type="button" disabled={pending} aria-describedby={`${id}-h`} onClick={() => setDeclining(true)} className={`${action} bg-surface-0 text-ink`}>
                Can&apos;t fulfil
              </button>
            )}
          </div>
        )}
      </div>

      {declining && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!reason) return setError("Choose a reason.")
            if (reason === "other" && !note.trim()) return setError("Tell us a little more.")
            run(() => declineOrder(o.id, reason, note), "Order cancelled. The shopper is told and refunded. Update your stock so it doesn't sell again.")
          }}
          className="flex flex-col gap-3 border-t border-line pt-4"
        >
          <p className="text-body-s text-ink-muted">This cancels the order and refunds the shopper in full. It can&apos;t be undone, and it counts towards your cancellations.</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-r`} className="text-label uppercase text-ink-muted">
              Why can&apos;t you fulfil it?
            </label>
            <select
              id={`${id}-r`}
              ref={select}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={!!error && !reason}
              className="h-12 max-w-md rounded-sm border border-line-strong bg-surface-0 px-3 text-body text-ink focus:outline focus:outline-2 focus:outline-ink"
            >
              <option value="">Choose a reason</option>
              {REASONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <p className="text-[12px] leading-[18px] text-ink-muted">The shopper sees this reason.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-n`} className="text-label uppercase text-ink-muted">
              Note for our team{reason === "other" ? "" : " (optional)"}
            </label>
            <textarea
              id={`${id}-n`}
              rows={2}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="max-w-md rounded-sm border border-line-strong bg-surface-0 p-3 text-body text-ink focus:outline focus:outline-2 focus:outline-ink"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={`${action} bg-ink text-surface-100`}>
              {pending ? "Cancelling…" : "Cancel this order"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setDeclining(false)
                setError(null)
              }}
              className={`${action} bg-surface-0 text-ink`}
            >
              Keep it
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-body-s text-error">
          {error}
        </p>
      )}
    </article>
  )
}
