"use client"

import { useState } from "react"
import { sendGrievance, type FiledGrievance, type GrievanceInput } from "@lib/data/support"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, Field, FormErrorSummary, Icon, useOnline, type FormError } from "@modules/ui"
import { Turnstile } from "@modules/seller/components/turnstile"

/*
 * Grievance form (#47). Signed in or not. Signed-in shoppers can pick one
 * of their recent orders (the backend checks it is theirs). Errors show
 * under each field and in a summary at the top; validated on blur and on
 * submit, not on every key. The confirmation shows the reference and the
 * 48-hour / one-month dates and gives a copy of the complaint to keep
 * (EC-283); the acknowledgement email follows.
 */

export type OrderChoice = { id: string; number: string; meta: string }
type Errors = Partial<Record<keyof GrievanceInput, string>>

const IDS: Record<keyof GrievanceInput, string> = { name: "gr-name", email: "gr-email", phone: "gr-phone", order_id: "gr-order", description: "gr-desc" }
const ORDER = ["name", "email", "phone", "order_id", "description"] as const

function check(v: GrievanceInput): Errors {
  const e: Errors = {}
  const name = v.name.trim()
  if (name.length < 2) e.name = "Enter your name."
  else if (/https?:|www\.|[<>]/i.test(name)) e.name = "Use your name only."
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = "Enter an email like name@example.com. We send the acknowledgement there."
  const phone = v.phone.replace(/[\s-]/g, "").replace(/^(\+91|0)/, "")
  if (phone && !/^[6-9]\d{9}$/.test(phone)) e.phone = `Enter a 10-digit mobile number${/^\d+$/.test(phone) ? `. This one has ${phone.length}.` : "."}`
  const d = v.description.trim().length
  if (d < 20) e.description = `Describe what happened in at least 20 characters${d ? ` (${d} so far)` : ""}.`
  else if (d > 2000) e.description = "Keep it under 2,000 characters."
  return e
}

const dateTimeIn = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
const dateIn = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })

function copyRows({ reference, copy: c }: FiledGrievance): [string, string][] {
  return [
    ["Reference", reference],
    ["Sent on", `${dateIn(c.filed_at)}, ${new Date(c.filed_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} (India time)`],
    ["Name", c.name],
    ["Email", c.email],
    ...(c.phone ? [["Mobile", `+91 ${c.phone}`] as [string, string]] : []),
    ...(c.order_number ? [["Order", c.order_number] as [string, string]] : []),
  ]
}

/** The complaint as we recorded it, on screen and as a text file (EC-283). Made in the browser, so there is no address where someone else could open it. */
function ComplaintCopy({ filed }: { filed: FiledGrievance }) {
  const rows = copyRows(filed)
  const download = () => {
    const text = ["Your complaint to Selected by Mike", "", ...rows.map(([k, v]) => `${k}: ${v}`), "", "Complaint:", filed.copy.description, ""].join("\r\n")
    // The byte order mark makes older Windows apps read Malayalam and other scripts correctly.
    const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `complaint-${filed.reference}.txt`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  return (
    <section aria-labelledby="gr-copy-h" className="flex flex-col gap-3 border-t border-line pt-4" data-testid="grievance-copy">
      <h3 id="gr-copy-h" className="m-0 text-label uppercase">
        Your copy
      </h3>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-body-s">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-muted">{k}</dt>
            <dd className="m-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 max-h-[320px] overflow-y-auto whitespace-pre-wrap break-words text-body-s" tabIndex={0} aria-label="Your complaint">
        {filed.copy.description}
      </p>
      <p className="m-0 text-body-s text-ink-muted">Keep this copy. For your privacy we don&apos;t put the complaint in the email.</p>
      <button type="button" onClick={download} className={`${buttonClasses("outline")} self-start`}>
        Download my copy
      </button>
    </section>
  )
}

export function GrievanceForm({ initial, orders, signedIn }: { initial: { name: string; email: string; phone: string; order_id: string }; orders: OrderChoice[]; signedIn: boolean }) {
  const [v, setV] = useState<GrievanceInput>({ ...initial, description: "" })
  const [errors, setErrors] = useState<Errors>({})
  const [submitted, setSubmitted] = useState(false)
  const [token, setToken] = useState("")
  const [reset, setReset] = useState(0)
  const [state, setState] = useState<"idle" | "sending">("idle")
  const [formError, setFormError] = useState<{ message: string; sessionExpired?: boolean } | null>(null)
  const [done, setDone] = useState<FiledGrievance | null>(null)
  const online = useOnline()

  const set = (k: keyof GrievanceInput, value: string) => {
    setV((x) => ({ ...x, [k]: value }))
    // Once shown, an error clears as soon as the field is fixed.
    if (errors[k]) setErrors((e) => ({ ...e, [k]: check({ ...v, [k]: value })[k] }))
  }
  const blur = (k: keyof GrievanceInput) => () => {
    if (submitted || v[k]) setErrors((e) => ({ ...e, [k]: check(v)[k] }))
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col gap-3 border border-ink bg-surface-0 p-6 sm:p-8" data-testid="grievance-sent">
        <Icon name="check" size={40} className="text-success" />
        <h2 className="m-0 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">We&apos;ve got it. Reference {done.reference}</h2>
        <p className="m-0 text-body text-ink-muted">
          We&apos;ve emailed an acknowledgement to {v.email.trim()}. Our grievance officer will reply by {dateTimeIn(done.acknowledge_by)} at the latest and resolve it by {dateIn(done.resolve_by)}.
        </p>
        <p className="m-0 text-body text-ink-muted">Quote {done.reference} if you write to us about it.</p>
        <ComplaintCopy filed={done} />
        <div className="flex flex-wrap gap-3">
          {/* Signed-in shoppers can follow it in My tickets (#93); guests get our replies by email. */}
          {done.id && (
            <LocalizedClientLink href={`/help/tickets/${done.id}`} className={buttonClasses("primary")}>
              View my tickets
            </LocalizedClientLink>
          )}
          <LocalizedClientLink href="/help" className={buttonClasses(done.id ? "outline" : "primary")}>
            Back to help
          </LocalizedClientLink>
        </div>
      </div>
    )
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setSubmitted(true)
    setFormError(null)
    const e = check(v)
    setErrors(e)
    if (Object.values(e).some(Boolean)) return
    if (!online) return setFormError({ message: "You're offline. Check your Wi-Fi or mobile data; your complaint is still here." })
    setState("sending")
    const r = await sendGrievance(v, token).catch(() => ({ ok: false as const, message: "Something went wrong. Please try again." }))
    setReset((n) => n + 1)
    setToken("")
    setState("idle")
    if (r.ok) return setDone(r)
    if ("field" in r && r.field) setErrors((x) => ({ ...x, [r.field!]: r.message }))
    else setFormError({ message: r.message, sessionExpired: "sessionExpired" in r ? r.sessionExpired : false })
  }

  const summary: FormError[] = ORDER.filter((k) => errors[k]).map((k) => ({ fieldId: IDS[k], message: errors[k]! }))
  const descInvalid = !!errors.description

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6" aria-busy={state === "sending"}>
      <FormErrorSummary errors={summary} />
      <Field id={IDS.name} label="Your name" autoComplete="name" required maxLength={120} value={v.name} onChange={(e) => set("name", e.target.value)} onBlur={blur("name")} error={errors.name} />
      <Field
        id={IDS.email}
        type="email"
        label="Email"
        autoComplete="email"
        required
        maxLength={254}
        value={v.email}
        onChange={(e) => set("email", e.target.value)}
        onBlur={blur("email")}
        error={errors.email}
        hint="We send the acknowledgement and our reply here."
      />
      <Field
        id={IDS.phone}
        type="tel"
        inputMode="tel"
        label="Mobile (optional)"
        autoComplete="tel-national"
        prefix="+91"
        maxLength={16}
        value={v.phone}
        onChange={(e) => set("phone", e.target.value)}
        onBlur={blur("phone")}
        error={errors.phone}
        hint="Only if you'd like a call back."
      />
      {signedIn && orders.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={IDS.order_id} className="text-label uppercase text-ink-muted">
            Which order is it about? (optional)
          </label>
          <select
            id={IDS.order_id}
            value={v.order_id}
            onChange={(e) => set("order_id", e.target.value)}
            aria-invalid={errors.order_id ? true : undefined}
            aria-describedby={errors.order_id ? `${IDS.order_id}-error` : undefined}
            className={`h-12 rounded-sm border bg-surface-0 px-4 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${errors.order_id ? "border-error" : "border-line-strong"}`}
          >
            <option value="">Not about one order</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                Order #{o.number}
                {o.meta ? ` · ${o.meta}` : ""}
              </option>
            ))}
          </select>
          {errors.order_id && (
            <p id={`${IDS.order_id}-error`} className="flex items-start gap-1 text-body-s text-error">
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
              <span>{errors.order_id}</span>
            </p>
          )}
        </div>
      )}
      {!signedIn && (
        <p className="m-0 text-body-s text-ink-muted">
          About an order?{" "}
          <LocalizedClientLink href="/account" className="underline underline-offset-2">
            Sign in
          </LocalizedClientLink>{" "}
          first so we can link it, or mention the order number below.
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={IDS.description} className={`text-label uppercase ${descInvalid ? "text-error" : "text-ink-muted"}`}>
          Your complaint
        </label>
        <textarea
          id={IDS.description}
          rows={6}
          maxLength={2000}
          value={v.description}
          onChange={(e) => set("description", e.target.value)}
          onBlur={blur("description")}
          aria-invalid={descInvalid || undefined}
          aria-describedby={`${IDS.description}-${descInvalid ? "error" : "hint"}`}
          placeholder="What happened, what you've tried, and what you'd like us to do?"
          className={`w-full rounded-sm bg-surface-0 px-4 py-3 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${descInvalid ? "border-2 border-error" : "border border-line-strong"}`}
        />
        {descInvalid ? (
          <p id={`${IDS.description}-error`} className="flex items-start gap-1 text-body-s text-error">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>{errors.description}</span>
          </p>
        ) : (
          <p id={`${IDS.description}-hint`} className="m-0 text-body-s text-ink-muted">
            At least 20 characters. Order numbers, dates and item names help.
          </p>
        )}
      </div>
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
      <button type="submit" disabled={state === "sending"} className={`${buttonClasses("primary")} w-full disabled:opacity-60 sm:w-auto sm:self-start`}>
        {state === "sending" ? "Sending…" : "Send to the grievance officer"}
      </button>
    </form>
  )
}
