"use client"

import { useMemo, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { escalateTicket, reopenTicket, solveTicket, type ActionResult, type TicketThread } from "@lib/data/tickets"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon, useOnline } from "@modules/ui"

/*
 * Reply, Mark as solved, Escalate to the grievance officer (open tickets)
 * and "Was this sorted out?" with No, reopen (resolved, within the window).
 * After each action the server-rendered thread is refreshed.
 */

const MAX_PHOTOS = 3
const MAX_BYTES = 10 * 1024 * 1024
const btn = (primary: boolean) =>
  `inline-flex min-h-11 items-center px-4 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] border border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60 ${primary ? "bg-ink text-surface-100" : "bg-transparent text-ink"}`

function Problem({ message, sessionExpired }: { message: string; sessionExpired?: boolean }) {
  return (
    <div role="alert" className="flex flex-col gap-1.5">
      <p className="m-0 flex items-start gap-1.5 text-body-s text-error">
        <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
        <span>{message}</span>
      </p>
      {sessionExpired && (
        <LocalizedClientLink href="/account" className="self-start text-body-s underline underline-offset-2">
          Sign in again
        </LocalizedClientLink>
      )}
    </div>
  )
}

export function TicketActions({ ticket }: { ticket: TicketThread }) {
  const router = useRouter()
  const online = useOnline()
  const [body, setBody] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState<null | "reply" | "solve" | "reopen" | "escalate">(null)
  const [error, setError] = useState<{ message: string; sessionExpired?: boolean; field?: string } | null>(null)
  const [escalating, setEscalating] = useState(false)
  const [reason, setReason] = useState("")
  const [sorted, setSorted] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const previews = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  const offline = () => (setError({ message: "You're offline. Check your Wi-Fi or mobile data; your text is still here." }), true)
  const act = async (kind: "solve" | "reopen" | "escalate", run: () => Promise<ActionResult>, done: string) => {
    setError(null)
    if (!online && offline()) return
    setBusy(kind)
    const r = await run().catch(() => ({ ok: false as const, message: "Something went wrong. Please try again." }))
    setBusy(null)
    if (!r.ok) return setError(r)
    setNotice(r.grievance ? `Sent to the grievance officer as #${r.grievance.reference}. We acknowledge it within 48 hours.` : done)
    setEscalating(false)
    router.refresh()
  }

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (body.trim().length < 2) return setError({ field: "body", message: "Write your reply first." })
    if (photos.length > MAX_PHOTOS) return setError({ field: "photos", message: `Add up to ${MAX_PHOTOS} photos.` })
    if (photos.some((f) => f.size > MAX_BYTES)) return setError({ field: "photos", message: "Photos can be up to 10 MB each." })
    if (!online && offline()) return
    const f = new FormData()
    f.append("body", body.trim())
    photos.forEach((p) => f.append("photos", p))
    setBusy("reply")
    try {
      const res = await fetch(`/api/help/tickets/${ticket.id}/messages`, { method: "POST", body: f })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; field?: string; sessionExpired?: boolean } | null
      if (!data?.ok) return setError({ message: data?.message ?? "We couldn't send your reply. Please try again.", field: data?.field, sessionExpired: data?.sessionExpired })
      setBody("")
      setPhotos([])
      setNotice("Reply sent. We'll get back to you here.")
      router.refresh()
    } catch {
      setError({ message: "We couldn't reach the shop. Check your connection and try again." })
    } finally {
      setBusy(null)
    }
  }

  if (ticket.status === "resolved") {
    return (
      <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
        {notice && <p role="status" className="m-0 text-body-s text-success">{notice}</p>}
        {ticket.can_reopen ? (
          sorted ? (
            <p role="status" className="m-0 text-[14px] leading-[22px]">Thanks for letting us know.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="m-0 text-[14px] leading-[22px]">Was this sorted out?</p>
              <div className="flex gap-2">
                <button type="button" className={btn(false)} onClick={() => setSorted(true)}>
                  Yes
                </button>
                <button type="button" className={btn(false)} disabled={busy !== null} onClick={() => act("reopen", () => reopenTicket(ticket.id), "Reopened. Tell us what's still wrong below.")}>
                  {busy === "reopen" ? "Reopening…" : "No, reopen"}
                </button>
              </div>
            </div>
          )
        ) : (
          <p className="m-0 text-body-s text-ink-muted">
            Still a problem?{" "}
            <LocalizedClientLink href={`/help/new${ticket.order_id ? `?order=${ticket.order_id}` : ""}`} className="text-ink underline underline-offset-2">
              Report it again
            </LocalizedClientLink>
            .
          </p>
        )}
        {error && <Problem {...error} />}
      </div>
    )
  }

  if (!ticket.can_reply) {
    return ticket.status === "escalated" ? (
      <p className="m-0 border-t border-line px-5 pb-5 pt-4 text-body-s text-ink-muted">Replies for this now go on the grievance{ticket.escalated_to ? ` #${ticket.escalated_to.reference}` : ""}.</p>
    ) : null
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line px-5 pb-5 pt-4">
      {notice && <p role="status" className="m-0 text-body-s text-success">{notice}</p>}
      <form onSubmit={send} noValidate className="flex flex-col gap-2.5" aria-busy={busy === "reply"}>
        <label htmlFor="tk-r" className="text-label uppercase text-ink-muted">
          Reply
        </label>
        <textarea
          id="tk-r"
          rows={3}
          maxLength={2000}
          value={body}
          onChange={(e) => (setBody(e.target.value), error?.field === "body" && setError(null))}
          aria-invalid={error?.field === "body" || undefined}
          aria-describedby={error?.field === "body" ? "tk-r-error" : undefined}
          className={`w-full resize-y rounded-sm bg-surface-0 px-3.5 py-2.5 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${error?.field === "body" ? "border-2 border-error" : "border border-line-strong"}`}
        />
        {error?.field === "body" && (
          <p id="tk-r-error" className="m-0 flex items-start gap-1 text-body-s text-error">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>{error.message}</span>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {photos.map((f, i) => (
            <div key={`${f.name}-${i}`} className="relative h-14 w-14 overflow-hidden bg-photo-bg">
              {/* Local preview of the shopper's own file before upload; next/image can't show blob: URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previews[i]} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
              <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="absolute right-0.5 top-0.5 flex h-6 w-6 items-center justify-center rounded-circle bg-surface-0">
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="relative inline-flex min-h-11 cursor-pointer items-center border border-dashed border-line-strong px-3 text-[13px] focus-within:outline focus-within:outline-2 focus-within:outline-ink">
              Add photos (optional)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                aria-label="Add photos to your reply"
                className="absolute inset-0 cursor-pointer opacity-0"
                onChange={(e) => {
                  const next = [...photos, ...Array.from(e.target.files ?? [])]
                  setPhotos(next.slice(0, MAX_PHOTOS))
                  if (next.length > MAX_PHOTOS) setError({ field: "photos", message: `Add up to ${MAX_PHOTOS} photos.` })
                  e.target.value = ""
                }}
              />
            </label>
          )}
        </div>
        {error?.field === "photos" && <Problem message={error.message} />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {ticket.can_escalate ? (
            <button type="button" className="text-[13px] leading-5 text-ink underline underline-offset-2" aria-expanded={escalating} onClick={() => setEscalating(!escalating)}>
              Escalate to the grievance officer
            </button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn(false)} disabled={busy !== null} onClick={() => act("solve", () => solveTicket(ticket.id), "Marked as solved. Thanks for letting us know.")}>
              {busy === "solve" ? "Saving…" : "Mark as solved"}
            </button>
            <button type="submit" className={btn(true)} disabled={busy !== null}>
              {busy === "reply" ? "Sending…" : "Send reply"}
            </button>
          </div>
        </div>
      </form>
      {escalating && (
        <div className="flex flex-col gap-2 border border-line bg-surface-100 p-4">
          <label htmlFor="tk-esc" className="text-label uppercase text-ink-muted">
            What&apos;s still wrong?
          </label>
          <textarea
            id="tk-esc"
            rows={4}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full resize-y rounded-sm border border-line-strong bg-surface-0 px-3.5 py-2.5 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          />
          <p className="m-0 text-body-s text-ink-muted">At least 20 characters. The grievance officer acknowledges within 48 hours and resolves it within one month. This ticket then closes and continues there.</p>
          <button type="button" className={`${btn(true)} self-start`} disabled={busy !== null} onClick={() => act("escalate", () => escalateTicket(ticket.id, reason), "")}>
            {busy === "escalate" ? "Sending…" : "Send to the grievance officer"}
          </button>
        </div>
      )}
      {error && error.field !== "body" && error.field !== "photos" && <Problem {...error} />}
    </div>
  )
}
