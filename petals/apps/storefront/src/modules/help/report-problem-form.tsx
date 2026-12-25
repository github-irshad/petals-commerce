"use client"

import { useEffect, useMemo, useState } from "react"
import { orderParts, type OrderParts } from "@lib/data/support"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, FormErrorSummary, Icon, useOnline, type FormError } from "@modules/ui"
import { Turnstile } from "@modules/seller/components/turnstile"
import type { OrderChoice } from "./grievance-form"

/*
 * Report a problem (#185, design canvas "Help" ticket and ticket-error):
 * 1 · topic, 2 · which order (skipped for account questions), optionally
 * the package or item, description (20+ characters), up to 3 photos, how
 * we should reply, Send to support. Errors show under each field and in a
 * summary at the top; they clear as each field is fixed. The confirmation
 * shows the ticket reference.
 */

const TOPICS = [
  ["delivery", "Delivery"],
  ["damaged_or_wrong", "Damaged or wrong item"],
  ["return_or_refund", "Return or refund"],
  ["payment", "Payment"],
  ["account", "Account"],
  ["other", "Something else"],
] as const
type Topic = (typeof TOPICS)[number][0]
type Via = "sms" | "whatsapp" | "email"
const VIA: [Via, string][] = [
  ["sms", "SMS"],
  ["whatsapp", "WhatsApp"],
  ["email", "Email"],
]
const NONE = "none"
const MAX_PHOTOS = 3
const MAX_BYTES = 10 * 1024 * 1024
const IDS = { topic: "tk-topic", order_id: "tk-order", description: "tk-d", photos: "tk-photos", reply_via: "tk-via" } as const
type Key = keyof typeof IDS
type Errors = Partial<Record<Key, string>>

const pill = (on: boolean) =>
  `min-h-11 rounded-circle border px-4 text-[14px] font-medium leading-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${on ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-transparent text-ink"}`

export function ReportProblemForm({ orders, initialOrder, hasEmail, hasPhone }: { orders: OrderChoice[]; initialOrder: string; hasEmail: boolean; hasPhone: boolean }) {
  const [topic, setTopic] = useState<Topic | null>(null)
  const [order, setOrder] = useState<string>(initialOrder || (orders.length ? "" : NONE))
  const [part, setPart] = useState("")
  const [parts, setParts] = useState<{ id: string; data: OrderParts | null | "loading" | "error" }>({ id: "", data: null })
  const [description, setDescription] = useState("")
  const [photos, setPhotos] = useState<File[]>([])
  const [via, setVia] = useState<Via>(hasPhone ? "sms" : "email")
  const [errors, setErrors] = useState<Errors>({})
  const [submitted, setSubmitted] = useState(false)
  const [token, setToken] = useState("")
  const [reset, setReset] = useState(0)
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState<{ message: string; sessionExpired?: boolean } | null>(null)
  const [done, setDone] = useState<{ id: string | null; reference: string; reply_via: Via } | null>(null)
  const online = useOnline()
  const needsOrder = topic !== "account"
  const previews = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  // The packages and items of the chosen order, for the optional "which item?" picker.
  useEffect(() => {
    if (!order || order === NONE || parts.id === order) return
    let live = true
    setParts({ id: order, data: "loading" })
    orderParts(order)
      .then((d) => live && setParts({ id: order, data: typeof d === "string" ? "error" : d }))
      .catch(() => live && setParts({ id: order, data: "error" }))
    return () => {
      live = false
    }
  }, [order, parts.id])

  const check = (s: { topic: Topic | null; order: string; description: string; photos: File[]; via: Via }): Errors => {
    const e: Errors = {}
    if (!s.topic) e.topic = "Pick what it's about."
    if (s.topic !== "account" && !s.order) e.order_id = "Choose the order, or \"Not about an order\"."
    const d = s.description.trim().length
    if (d < 20) e.description = `Describe the problem in at least 20 characters${d ? ` (${d} so far)` : ""}.`
    else if (d > 2000) e.description = "Keep it under 2,000 characters."
    if (s.photos.length > MAX_PHOTOS) e.photos = `Add up to ${MAX_PHOTOS} photos.`
    else if (s.photos.some((f) => f.size > MAX_BYTES)) e.photos = "Photos can be up to 10 MB each."
    else if (s.photos.some((f) => !/^image\/(jpeg|png|webp|avif)$/.test(f.type))) e.photos = "Add photos or screenshots: JPG, PNG, WebP or AVIF."
    if (s.via === "email" && !hasEmail) e.reply_via = "Add and confirm an email in your profile first, or choose SMS or WhatsApp."
    if (s.via !== "email" && !hasPhone) e.reply_via = "Your account has no mobile number. Choose email."
    return e
  }
  const state = { topic, order, description, photos, via }
  // Once shown, an error is rechecked on every change so it clears as soon as the field is fixed.
  const recheck = (next: Partial<typeof state>) => {
    if (!submitted && !Object.values(errors).some(Boolean)) return
    const e = check({ ...state, ...next })
    setErrors((old) => Object.fromEntries(Object.keys(old).map((k) => [k, e[k as Key]])) as Errors)
  }

  if (done) {
    const by = done.reply_via === "sms" ? "SMS" : done.reply_via === "whatsapp" ? "WhatsApp" : "email"
    return (
      <div role="status" className="flex flex-col gap-3 border border-ink bg-surface-0 p-6 sm:p-8" data-testid="ticket-sent">
        <Icon name="check" size={40} className="text-success" />
        <h1 className="m-0 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">We&apos;ve got it. Ticket #{done.reference}</h1>
        <p className="m-0 text-body text-ink-muted">
          A person from our team will read it and reply by {by} and in My tickets. If it&apos;s about an item, we&apos;ll bring the seller in and keep you updated there. Quote #{done.reference} if you contact us about it.
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <LocalizedClientLink href={done.id ? `/help/tickets/${done.id}` : "/help/tickets"} className={buttonClasses("primary")}>
            View my tickets
          </LocalizedClientLink>
          <LocalizedClientLink href="/account/orders" className={buttonClasses("outline")}>
            Your orders
          </LocalizedClientLink>
        </div>
      </div>
    )
  }

  const addPhotos = (list: FileList | null) => {
    if (!list?.length) return
    const next = [...photos, ...Array.from(list)].slice(0, MAX_PHOTOS + 1)
    setPhotos(next.slice(0, MAX_PHOTOS))
    const e = check({ ...state, photos: next })
    setErrors((x) => ({ ...x, photos: next.length > MAX_PHOTOS ? `Add up to ${MAX_PHOTOS} photos.` : e.photos }))
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setSubmitted(true)
    setFormError(null)
    const e = check(state)
    setErrors(e)
    if (Object.values(e).some(Boolean)) return
    if (!online) return setFormError({ message: "You're offline. Check your Wi-Fi or mobile data; your ticket is still here." })
    const f = new FormData()
    f.append("topic", topic!)
    if (needsOrder && order && order !== NONE) {
      f.append("order_id", order)
      const [pkg, item] = part.split("|")
      if (pkg) f.append("package_order_id", pkg)
      if (pkg && item) f.append("line_item_id", item)
    }
    f.append("description", description.trim())
    f.append("reply_via", via)
    photos.forEach((p) => f.append("photos", p))
    if (token) f.append("turnstile", token)
    setSending(true)
    try {
      const res = await fetch("/api/help/tickets", { method: "POST", body: f })
      const data = (await res.json().catch(() => null)) as { ok?: boolean; id?: string; reference?: string; reply_via?: Via; message?: string; field?: Key; sessionExpired?: boolean } | null
      if (data?.ok && data.reference) return setDone({ id: data.id ?? null, reference: data.reference, reply_via: data.reply_via ?? via })
      const message = data?.message ?? "We couldn't send your ticket. Please try again."
      if (data?.field && data.field in IDS) setErrors((x) => ({ ...x, [data.field!]: message }))
      else setFormError({ message, sessionExpired: !!data?.sessionExpired })
    } catch {
      setFormError({ message: "We couldn't reach the shop. Check your connection and try again." })
    } finally {
      setSending(false)
      setToken("")
      setReset((n) => n + 1)
    }
  }

  const order_ = ["topic", "order_id", "description", "photos", "reply_via"] as Key[]
  const summary: FormError[] = order_.filter((k) => errors[k]).map((k) => ({ fieldId: IDS[k], message: errors[k]! }))
  const errLine = (k: Key) =>
    errors[k] ? (
      <p id={`${IDS[k]}-error`} className="m-0 flex items-start gap-1 text-body-s text-error">
        <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
        <span>{errors[k]}</span>
      </p>
    ) : null
  const legend = (k: Key, text: string) => <legend className={`m-0 mb-2.5 p-0 text-label uppercase ${errors[k] ? "text-error" : "text-ink"}`}>{text}</legend>
  const p = parts.id === order ? parts.data : null

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-busy={sending}>
      <FormErrorSummary errors={summary} />

      <fieldset className="m-0 min-w-0 border-0 p-0" aria-describedby={errors.topic ? `${IDS.topic}-error` : undefined}>
        {legend("topic", "1 · What's it about?")}
        <div id={IDS.topic} tabIndex={-1} role="radiogroup" aria-label="What's it about?" className="flex flex-wrap gap-2 outline-none">
          {TOPICS.map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={topic === key} className={pill(topic === key)} onClick={() => (setTopic(key), recheck({ topic: key }))}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-2">{errLine("topic")}</div>
      </fieldset>

      {needsOrder && (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" aria-describedby={errors.order_id ? `${IDS.order_id}-error` : undefined}>
          {legend("order_id", "2 · Which order?")}
          <div id={IDS.order_id} tabIndex={-1} role="radiogroup" aria-label="Which order?" className="flex flex-col gap-2 outline-none">
            {[...orders, { id: NONE, number: "", meta: "" }].map((o) => {
              const on = order === o.id
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => (setOrder(o.id), setPart(""), recheck({ order: o.id }))}
                  className={`flex items-center gap-3 border bg-surface-0 p-3.5 text-left text-[14px] leading-5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${on ? "border-ink" : "border-line"}`}
                >
                  <span aria-hidden="true" className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-circle border border-ink">
                    <span className={`h-2.5 w-2.5 rounded-circle ${on ? "bg-ink" : "bg-transparent"}`} />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{o.id === NONE ? "Not about an order" : `Order #${o.number}`}</span>
                    {o.meta && <span className="truncate text-[13px] text-ink-muted">{o.meta}</span>}
                  </span>
                </button>
              )
            })}
          </div>
          {errLine("order_id")}
          {order && order !== NONE && (
            <div className="flex flex-col gap-1.5 pt-2">
              <label htmlFor="tk-part" className="text-label uppercase text-ink-muted">
                Which item? (optional)
              </label>
              {p === "loading" ? (
                <p className="m-0 text-body-s text-ink-muted" aria-live="polite">
                  Loading this order&apos;s items…
                </p>
              ) : p === "error" || p === null ? (
                <p className="m-0 text-body-s text-ink-muted">We couldn&apos;t load the items. Mention the item in your description instead.</p>
              ) : (
                <select
                  id="tk-part"
                  value={part}
                  onChange={(e) => setPart(e.target.value)}
                  className="h-12 rounded-sm border border-line-strong bg-surface-0 px-4 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
                >
                  <option value="">The whole order</option>
                  {p.packages.map((pk) => (
                    <optgroup key={pk.order_id} label={pk.label}>
                      {p.packages.length > 1 && <option value={pk.order_id}>All of {pk.label}</option>}
                      {pk.items.map((it) => (
                        <option key={it.id} value={`${pk.order_id}|${it.id}`}>
                          {it.title}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
            </div>
          )}
        </fieldset>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={IDS.description} className={`text-label uppercase ${errors.description ? "text-error" : "text-ink-muted"}`}>
          {errors.description ? "Describe the problem · at least 20 characters" : "Describe the problem"}
        </label>
        <textarea
          id={IDS.description}
          rows={5}
          maxLength={2000}
          value={description}
          onChange={(e) => (setDescription(e.target.value), recheck({ description: e.target.value }))}
          onBlur={() => (submitted || description) && setErrors((x) => ({ ...x, description: check(state).description }))}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={`${IDS.description}-${errors.description ? "error" : "hint"}`}
          placeholder="What happened, and what would you like us to do?"
          className={`w-full resize-y rounded-sm bg-surface-0 px-3.5 py-3 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${errors.description ? "border-2 border-error" : "border border-line-strong"}`}
        />
        {errors.description ? (
          errLine("description")
        ) : (
          <p id={`${IDS.description}-hint`} className="m-0 text-body-s text-ink-muted">
            At least 20 characters. Order numbers and item names help.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p id={`${IDS.photos}-label`} className={`m-0 text-label uppercase ${errors.photos ? "text-error" : "text-ink"}`}>
          Photos or screenshots (optional)
        </p>
        <div className="flex flex-wrap gap-2">
          {photos.map((f, i) => (
            <div key={`${f.name}-${i}`} className="relative h-[88px] w-[88px] overflow-hidden bg-photo-bg">
              {/* Local preview of the shopper's own file before upload; next/image can't show blob: URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previews[i]} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => {
                  const next = photos.filter((_, j) => j !== i)
                  setPhotos(next)
                  recheck({ photos: next })
                }}
                className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-circle bg-surface-0 text-ink"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <label className="relative flex h-[88px] w-[88px] cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-line-strong text-[12px] text-ink focus-within:outline focus-within:outline-2 focus-within:outline-ink">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>Add</span>
              <input
                id={IDS.photos}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                aria-label="Add photos or screenshots"
                aria-describedby={errors.photos ? `${IDS.photos}-error` : `${IDS.photos}-hint`}
                className="absolute inset-0 cursor-pointer opacity-0"
                onChange={(e) => {
                  addPhotos(e.target.files)
                  e.target.value = ""
                }}
              />
            </label>
          )}
        </div>
        {errors.photos ? (
          errLine("photos")
        ) : (
          <p id={`${IDS.photos}-hint`} className="m-0 text-body-s text-ink-muted">
            Up to 3, 10 MB each. Only our support team sees them.
          </p>
        )}
      </div>

      <fieldset className="m-0 min-w-0 border-0 p-0">
        {legend("reply_via", "How should we reply?")}
        <div id={IDS.reply_via} tabIndex={-1} role="radiogroup" aria-label="How should we reply?" className="flex flex-wrap gap-2 outline-none">
          {VIA.map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={via === key} className={pill(via === key)} onClick={() => (setVia(key), recheck({ via: key }))}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-2">{errLine("reply_via")}</div>
        {!hasEmail && !errors.reply_via && (
          <p className="m-0 mt-2 text-body-s text-ink-muted">
            For email replies,{" "}
            <LocalizedClientLink href="/account/profile" className="underline underline-offset-2">
              add an email to your profile
            </LocalizedClientLink>
            .
          </p>
        )}
      </fieldset>

      <Turnstile onToken={setToken} resetKey={reset} />
      {formError && (
        <div role="alert" className="flex flex-col gap-2 border border-error bg-surface-0 p-4">
          <p className="m-0 flex items-start gap-2 text-body text-error">
            <Icon name="alert" size={20} className="mt-0.5 shrink-0" />
            <span>{formError.message}</span>
          </p>
          {formError.sessionExpired && (
            <LocalizedClientLink href="/account" className="self-start text-body-s underline underline-offset-2">
              Sign in again
            </LocalizedClientLink>
          )}
        </div>
      )}
      <button type="submit" disabled={sending} className={`${buttonClasses("primary")} w-full disabled:opacity-60 sm:w-auto sm:self-start`}>
        {sending ? "Sending…" : "Send to support"}
      </button>
    </form>
  )
}
