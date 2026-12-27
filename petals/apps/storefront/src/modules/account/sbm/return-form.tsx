"use client"

import Image from "next/image"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { requestReturn, type ReturnOptions } from "@lib/data/returns"
import { STATES } from "@lib/seller/rules"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button, Field, useOnline } from "@modules/ui"
import { dayIn } from "./order-status"

/*
 * Return an item (#183, design canvas "Account" return view): 1 · which
 * items; 2 · a reason per item, photos (required for damaged, different
 * from the photos and wrong item, or when the backend asks for them) and an
 * optional note; 3 · pickup address and how the refund is paid (original
 * method online; UPI ID for cash on delivery). No refund or pickup time is
 * promised (lifecycles §7 ⚑). The backend checks everything again.
 */

const STATE_NAMES: Record<string, string> = Object.fromEntries(STATES)
type Photo = { id: string; url: string }
type Line = { on: boolean; reason: string; note: string; photos: Photo[]; uploading: boolean; error?: string }

const addr = (a: { name: string; address_1: string; address_2: string | null; city: string; province: string; postal_code: string }) =>
  [a.address_1, a.address_2, `${a.city} ${a.postal_code}`].filter(Boolean).join(", ") + (STATE_NAMES[a.province] ? `, ${STATE_NAMES[a.province]}` : "")

export function ReturnForm({ orderId, orderNumber, packageId, options }: { orderId: string; orderNumber: string; packageId: string; options: ReturnOptions }) {
  const router = useRouter()
  const online = useOnline()
  const [lines, setLines] = useState<Record<string, Line>>(() => Object.fromEntries(options.items.map((i) => [i.id, { on: false, reason: "", note: "", photos: [], uploading: false }])))
  const [pickup, setPickup] = useState<string>(options.pickup.delivery ? "delivery" : options.pickup.saved[0]?.id ?? "")
  const [upi, setUpi] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string>()
  const [done, setDone] = useState<{ label: string; review: boolean } | null>(null)
  const [pending, start] = useTransition()
  const set = (id: string, patch: Partial<Line>) => setLines((l) => ({ ...l, [id]: { ...l[id], ...patch } }))
  const chosen = options.items.filter((i) => i.returnable && lines[i.id]?.on)
  // One parcel, one refund rule: with mixed reasons the backend uses the one kindest to the shopper, in this order.
  const cases = chosen.map((i) => options.reasons.find((r) => r.code === lines[i.id].reason)?.refund_case)
  const refundCase = cases.every(Boolean) ? (["return_seller_fault", "return_fit", "return_changed_mind"] as const).find((c) => cases.includes(c)) : undefined
  const refundTerms = refundCase && options.refund_terms?.[refundCase]
  const needsPhotos = (reason: string) => options.photos_required || !!options.reasons.find((r) => r.code === reason)?.photos_required

  async function addPhoto(id: string, file: File | undefined) {
    if (!file) return
    if (!online) return set(id, { error: "You're offline. Connect to the internet to add photos." })
    if (file.size > 10 * 1024 * 1024) return set(id, { error: "Photos can be up to 10 MB each." })
    set(id, { uploading: true, error: undefined })
    try {
      const f = new FormData()
      f.append("file", file)
      const res = await fetch("/api/returns/photos", { method: "POST", body: f })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; id?: string; message?: string; sessionExpired?: boolean } | null
      if (data?.ok && data.id) setLines((l) => ({ ...l, [id]: { ...l[id], uploading: false, photos: [...l[id].photos, { id: data.id!, url: `/api/returns/photos/${data.id}` }] } }))
      else {
        set(id, { uploading: false, error: data?.message ?? "We couldn't add that photo. Please try another one." })
        if (data?.sessionExpired) setTimeout(() => router.refresh(), 3000)
      }
    } catch {
      set(id, { uploading: false, error: "We couldn't reach the shop. Check your connection and try again." })
    }
  }

  function submit() {
    const e: Record<string, string> = {}
    if (!chosen.length) e.items = "Pick at least one item above."
    for (const i of chosen) {
      const l = lines[i.id]
      if (!l.reason) e[`reason-${i.id}`] = "Choose a reason."
      else if (needsPhotos(l.reason) && l.photos.length < options.min_photos) e[`photos-${i.id}`] = `Add at least ${options.min_photos} photos: the whole item, and the problem up close.`
    }
    if (!pickup) e.pickup = "Choose a pickup address."
    if (options.refund_method === "upi" && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(upi.trim())) e.upi = "Enter a UPI ID like name@bank."
    setErrors(e)
    setFormError(undefined)
    if (Object.keys(e).length) return
    if (!online) return setFormError("You're offline. Connect to the internet and try again.")
    start(async () => {
      const r = await requestReturn(orderId, packageId, {
        items: chosen.map((i) => ({ line_item_id: i.id, quantity: i.returnable_quantity, reason: lines[i.id].reason, ...(lines[i.id].note.trim() ? { note: lines[i.id].note.trim().slice(0, 500) } : {}), photo_ids: lines[i.id].photos.map((p) => p.id) })),
        pickup: pickup === "delivery" ? { type: "delivery" } : { type: "saved", address_id: pickup },
        ...(options.refund_method === "upi" ? { upi_id: upi.trim() } : {}),
      })
      if (!r.ok) {
        setFormError(r.message)
        if (r.signedOut) setTimeout(() => router.refresh(), 3000)
        return
      }
      setDone({ label: r.label, review: r.status === "team_review" })
    })
  }

  const back = `/account/orders/details/${orderId}`
  if (done) {
    return (
      <div className="flex flex-col gap-4" data-testid="return-done" role="status">
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">{done.label}</h1>
        <p className="m-0 text-[15px] leading-6 text-ink-muted">
          {done.review ? "We're reviewing your return and will let you know what happens next." : "We'll arrange the pickup and let you know when it's booked."} Pack it in the original box with tags attached.
        </p>
        <LocalizedClientLink href={back} className="inline-flex min-h-12 items-center justify-center self-start border border-ink bg-ink px-8 text-[12px] font-semibold uppercase tracking-[0.12em] text-surface-100">
          Back to order #{orderNumber}
        </LocalizedClientLink>
      </div>
    )
  }

  const legend = "m-0 mb-3 text-[11px] font-semibold uppercase leading-4 tracking-[0.16em] text-ink-muted"
  return (
    <div className="flex w-full max-w-[720px] flex-col gap-7" data-testid="return-form">
      <LocalizedClientLink href={back} className="inline-flex min-h-11 items-center gap-1.5 self-start text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Order #{orderNumber}
      </LocalizedClientLink>
      <div className="flex flex-col gap-2">
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">Return an item</h1>
        <p className="m-0 text-[14px] leading-[22px] text-ink-muted">
          Returns go back to the seller who shipped the item.{options.return_until ? ` Return window closes on ${dayIn(options.return_until)}.` : ""}
        </p>
      </div>

      <fieldset className="m-0 border-0 p-0" aria-describedby={errors.items ? "rt-items-err" : undefined}>
        <legend className={legend}>1 · Which items? Pick one or more</legend>
        <div className="flex flex-col gap-2">
          {options.items.map((i) => {
            const on = !!lines[i.id]?.on
            const off = !i.returnable
            const note = i.why === "hygiene" ? "Not returnable (hygiene). Report damage within 48 hours instead." : i.why === "already_returned" ? "Already returned" : i.why ? "Not returnable" : options.return_until ? `Return until ${dayIn(options.return_until)}` : ""
            return (
              <label key={i.id} className={`flex min-h-14 items-center gap-3.5 border px-4 py-3 ${off ? "cursor-not-allowed border-line bg-surface-200 text-ink-muted" : on ? "cursor-pointer border-ink bg-surface-0" : "cursor-pointer border-line bg-surface-0"}`}>
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-ink" disabled={off} checked={on} onChange={() => set(i.id, { on: !on })} data-testid="return-item" />
                <span className="relative aspect-[4/5] w-11 shrink-0 overflow-hidden bg-photo-bg">{i.thumbnail && <Image src={i.thumbnail} alt="" fill sizes="44px" className="object-cover" />}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-[14px] font-medium leading-5">{[i.title, i.variant].filter(Boolean).join(" · ")}{i.returnable_quantity > 1 ? ` × ${i.returnable_quantity}` : ""}</span>
                  <span className="text-[12px] leading-[18px] text-ink-muted">{note}</span>
                </span>
              </label>
            )
          })}
        </div>
        {errors.items && <p id="rt-items-err" className="mt-2 text-body-s text-error">{errors.items}</p>}
        {options.items.some((i) => i.why === "hygiene") && (
          <p className="mt-2 text-[13px] leading-5 text-ink-muted">
            Skin and hair care arrived damaged? <LocalizedClientLink href={`/help/new?order=${orderId}`} className="underline underline-offset-2">Report a problem</LocalizedClientLink> within 48 hours of delivery.
          </p>
        )}
      </fieldset>

      <div className="flex flex-col gap-3">
        <p className={legend}>2 · Tell us about each item</p>
        {!chosen.length && <p className="m-0 text-[14px] leading-5 text-ink-muted">Pick at least one item above.</p>}
        {chosen.map((i) => {
          const l = lines[i.id]
          const need = !!l.reason && needsPhotos(l.reason)
          return (
            <article key={i.id} className="flex flex-col gap-4 border border-line bg-surface-0 p-4 sm:p-5" aria-label={i.title}>
              <p className="m-0 text-[14px] font-semibold leading-5">{[i.title, i.variant].filter(Boolean).join(" · ")}</p>
              <fieldset className="m-0 border-0 p-0" aria-describedby={errors[`reason-${i.id}`] ? `rt-r-${i.id}` : undefined}>
                <legend className="mb-2 text-label uppercase text-ink-muted">Reason</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {options.reasons.map((r) => (
                    <label key={r.code} className={`flex min-h-11 cursor-pointer items-center gap-3 border px-3 text-[14px] leading-5 ${l.reason === r.code ? "border-ink" : "border-line"}`}>
                      <input type="radio" name={`reason-${i.id}`} className="h-5 w-5 accent-ink" checked={l.reason === r.code} onChange={() => set(i.id, { reason: r.code })} />
                      {r.label}
                    </label>
                  ))}
                </div>
                {errors[`reason-${i.id}`] && <p id={`rt-r-${i.id}`} className="mt-2 text-body-s text-error">{errors[`reason-${i.id}`]}</p>}
              </fieldset>
              <div className="flex flex-col gap-2">
                <p className="m-0 text-[14px] font-medium leading-5">
                  Photos of this item <span className={need || options.photos_required ? "text-error" : "text-ink-muted"}>{need || options.photos_required ? "(required)" : "(optional)"}</span>
                </p>
                <p className="m-0 text-[13px] leading-5 text-ink-muted">{need || options.photos_required ? `Add at least ${options.min_photos} photos: the whole item, and the problem up close.` : "Optional, but photos help the seller approve faster."}</p>
                <div className="flex flex-wrap gap-2">
                  {l.photos.map((p, k) => (
                    <span key={p.id} className="relative h-20 w-20 overflow-hidden border border-line bg-photo-bg">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private, owner-only photo served by our route; not for the image optimiser */}
                      <img src={p.url} alt={`Photo ${k + 1} of ${i.title}`} className="h-full w-full object-cover" />
                      <button type="button" onClick={() => set(i.id, { photos: l.photos.filter((x) => x.id !== p.id) })} className="absolute right-0 top-0 min-h-8 min-w-8 bg-ink/80 text-[12px] text-surface-100" aria-label={`Remove photo ${k + 1} of ${i.title}`}>
                        ✕
                      </button>
                    </span>
                  ))}
                  {l.photos.length < options.max_photos && (
                    <label className={`flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-line-strong text-[12px] ${l.uploading ? "opacity-60" : ""}`}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                      <span>{l.uploading ? "Adding…" : "Add photo"}</span>
                      <input type="file" accept="image/*" className="sr-only" disabled={l.uploading} aria-label={`Add a photo of ${i.title}`} onChange={(e) => { void addPhoto(i.id, e.target.files?.[0]); e.target.value = "" }} />
                    </label>
                  )}
                </div>
                {(l.error || errors[`photos-${i.id}`]) && <p className="m-0 text-body-s text-error" role="alert">{l.error ?? errors[`photos-${i.id}`]}</p>}
                <label htmlFor={`rt-note-${i.id}`} className="mt-1 text-label uppercase text-ink-muted">Anything to add? (optional)</label>
                <textarea id={`rt-note-${i.id}`} rows={2} maxLength={500} value={l.note} onChange={(e) => set(i.id, { note: e.target.value })} className="w-full rounded-sm border border-line-strong bg-surface-0 p-3 text-body outline-none focus:border-ink" />
              </div>
            </article>
          )
        })}
      </div>

      <div className="flex flex-col gap-3">
        <p className={legend}>3 · Pickup and refund (same for all items)</p>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-label uppercase text-ink-muted">Pickup from</legend>
          {options.pickup.delivery && (
            <label className={`flex min-h-11 cursor-pointer items-start gap-3 border p-3 text-[14px] leading-5 ${pickup === "delivery" ? "border-ink" : "border-line"}`}>
              <input type="radio" name="pickup" className="mt-0.5 h-5 w-5 accent-ink" checked={pickup === "delivery"} onChange={() => setPickup("delivery")} />
              <span><strong className="font-semibold">Delivery address:</strong> {addr(options.pickup.delivery)}</span>
            </label>
          )}
          {options.pickup.saved.map((a) => (
            <label key={a.id} className={`flex min-h-11 cursor-pointer items-start gap-3 border p-3 text-[14px] leading-5 ${pickup === a.id ? "border-ink" : "border-line"}`}>
              <input type="radio" name="pickup" className="mt-0.5 h-5 w-5 accent-ink" checked={pickup === a.id} onChange={() => setPickup(a.id)} />
              <span>{a.label ? <strong className="font-semibold">{a.label}: </strong> : null}{addr(a)}</span>
            </label>
          ))}
          {errors.pickup && <p className="text-body-s text-error">{errors.pickup}</p>}
        </fieldset>
        <div className="flex flex-col gap-1.5 border border-line bg-surface-0 p-4 text-[14px] leading-[22px]">
          <p className="m-0"><strong className="font-semibold">Pickup by:</strong> {options.seller_name ? `${options.seller_name}’s courier` : "the seller’s courier"}</p>
          <p className="m-0">
            <strong className="font-semibold">Refund to:</strong> {options.refund_method === "upi" ? "your UPI account, after the seller receives and checks the item" : "your original payment method, after the seller receives and checks the item"}
          </p>
          {refundTerms && <p className="m-0" role="status" data-testid="return-refund-terms"><strong className="font-semibold">Your refund:</strong> {refundTerms}</p>}
        </div>
        {options.refund_method === "upi" && (
          <Field label="Your UPI ID" placeholder="name@bank" autoComplete="off" value={upi} onChange={(e) => setUpi(e.target.value)} error={errors.upi} hint="You paid cash on delivery, so we refund to UPI. We keep it encrypted." data-testid="return-upi" />
        )}
        <p className="m-0 flex gap-2 text-[13px] leading-5 text-ink-muted">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="mt-0.5 shrink-0">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5M12 8v.3" />
          </svg>
          <span>Pack it in the original box with tags attached. The courier checks the item at pickup; items that are worn, washed or missing tags can&apos;t be accepted.</span>
        </p>
      </div>

      {formError && <p role="alert" className="m-0 text-[14px] leading-5 text-error">{formError}</p>}
      <Button className="w-full sm:w-auto sm:self-start" pending={pending} pendingLabel="Sending…" onClick={submit} disabled={Object.values(lines).some((l) => l.uploading)} data-testid="return-submit">
        {chosen.length > 1 ? `Request return for ${chosen.length} items` : "Request return"}
      </Button>
    </div>
  )
}
