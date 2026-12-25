"use client"

import { useEffect, useState, useTransition } from "react"
import { confirmEmailCode, confirmNewNumber, saveMessagePrefs, saveProfile, sendCurrentNumberCode, sendEmailCode, sendNewNumberCode } from "@lib/data/account-profile"
import { Button } from "@modules/ui/components/button"
import { Field } from "@modules/ui/components/field"
import { clx } from "@modules/ui/components/clx"
import { formatMobile } from "../account-hub-nav"

/*
 * Profile (board #162, design: Account › Profile): personal details with
 * the verified mobile and "change number" (a code to the new number),
 * optional email, birthday and sizes; message preferences; "Your data"
 * is passed in below.
 */
export type ProfileData = {
  fullName: string
  phone: string | null
  email: string
  /** The confirmed email (#34), if any. */
  confirmedEmail: string | null
  birthday: string
  sizes: { top?: string; bottom?: string; shoe?: string }
  /** Message choices (#92); null when they couldn't be loaded. */
  prefs: { channel: "whatsapp" | "sms"; picks: boolean; offers: boolean } | null
}

const PREFS = [
  { k: "orders", title: "Order updates", text: "SMS and WhatsApp about orders, delivery and refunds. Always on.", locked: true },
  { k: "picks", title: "Mike’s picks, weekly", text: "One email a week with new finds." },
  { k: "offers", title: "Sales and offers", text: "Only when something good is on sale." },
] as const

function Switch({ on, locked, label, onToggle }: { on: boolean; locked?: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-disabled={locked || undefined}
      onClick={() => !locked && onToggle()}
      className={clx(
        "relative h-7 w-12 shrink-0 rounded-full border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink",
        on ? "border-ink bg-ink" : "border-line-strong bg-surface-200",
        locked && "cursor-not-allowed opacity-60"
      )}
    >
      <span className={clx("absolute top-[3px] h-5 w-5 rounded-full bg-surface-0 transition-[left]", on ? "left-[24px]" : "left-[3px]")} />
    </button>
  )
}

function ChangeNumber({ current, onDone }: { current: string; onDone: () => void }) {
  // 1. a code to the current number, 2. the new number, 3. a code to the new number.
  const [step, setStep] = useState<"start" | "current" | "phone" | "code">("start")
  const [currentCode, setCurrentCode] = useState("")
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string>()
  const [resendIn, setResendIn] = useState(0)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const sendCurrent = () =>
    start(async () => {
      setError(undefined)
      const r = await sendCurrentNumberCode()
      if (!r.ok) return setError(r.message)
      setResendIn(r.resend_in ?? 30)
      setStep("current")
    })
  const sendNew = () =>
    start(async () => {
      setError(undefined)
      const r = await sendNewNumberCode(phone)
      if (!r.ok) return setError(r.message)
      setResendIn(r.resend_in ?? 30)
      setStep("code")
    })
  const confirm = () =>
    start(async () => {
      setError(undefined)
      const r = await confirmNewNumber(phone, code, currentCode)
      if (!r.ok) {
        // A wrong code for the current number means starting again with a new one.
        if (r.message.startsWith("Code for your current number")) {
          setCurrentCode("")
          setCode("")
          setStep("start")
        }
        return setError(r.message)
      }
      onDone()
    })
  const next = () => {
    if (step === "start") sendCurrent()
    else if (step === "current" && currentCode.length === 6) {
      setError(undefined)
      setStep("phone")
    } else if (step === "phone") sendNew()
    else if (step === "code" && code.length === 6) confirm()
  }

  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, ""))

  return (
    // Not a <form>: it sits inside the Personal details form, and nested forms are invalid.
    <div
      role="group"
      aria-label="Change mobile number"
      className="mt-3 flex max-w-sm flex-col gap-3 border border-line p-4"
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        next()
      }}
      data-testid="change-number"
    >
      {step === "start" && (
        <p className="text-[14px] leading-5">
          First we’ll text a code to your current number, {current}, to check it’s you. No longer have that number? Contact us and we’ll help.
        </p>
      )}
      {error && step === "start" && (
        <p role="alert" className="text-[14px] leading-5 text-error">
          {error}
        </p>
      )}
      {step === "current" && (
        <Field label={`Code sent to ${current}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={currentCode} onChange={digits(setCurrentCode)} error={error} />
      )}
      {step === "phone" && (
        <Field label="New mobile number" prefix="+91" inputMode="numeric" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} error={error} hint="We'll text a code to the new number." />
      )}
      {step === "code" && (
        <Field
          label={`Code sent to +91 ${phone}`}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={digits(setCode)}
          error={error}
          hint="Your other devices will be signed out."
        />
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          onClick={next}
          pending={pending}
          pendingLabel={step === "code" ? "Changing…" : "Sending…"}
          disabled={(step === "current" && currentCode.length !== 6) || (step === "code" && code.length !== 6)}
        >
          {step === "start" ? "Send code" : step === "current" ? "Continue" : step === "phone" ? "Send code" : "Change number"}
        </Button>
        {(step === "current" || step === "code") && (
          <Button type="button" variant="link" disabled={resendIn > 0 || pending} onClick={step === "current" ? sendCurrent : sendNew}>
            {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
          </Button>
        )}
        <Button type="button" variant="link" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

// Confirm an email with a code sent to it (#34). Not a <form>: it sits inside Personal details.
function EmailConfirm({ email, confirmed }: { email: string; confirmed: boolean }) {
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState("")
  const [error, setError] = useState<string>()
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  if (confirmed || done) {
    return (
      <p className="flex items-center gap-2 text-[13px] leading-5">
        <span className="rounded-sm border border-success px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-success">Confirmed</span>
        Receipts and invoices go here.
      </p>
    )
  }
  if (!valid) return null
  const send = () =>
    start(async () => {
      setError(undefined)
      const r = await sendEmailCode(email)
      if (!r.ok) return setError(r.message)
      setSent(true)
    })
  const confirm = () =>
    start(async () => {
      setError(undefined)
      const r = await confirmEmailCode(code)
      if (!r.ok) return setError(r.message)
      setDone(true)
    })
  return (
    <div
      role="group"
      aria-label="Confirm your email"
      className="flex flex-col gap-3"
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        if (sent && code.length === 6) confirm()
      }}
      data-testid="email-confirm"
    >
      {!sent ? (
        <p className="flex flex-wrap items-center gap-3 text-[13px] leading-5 text-ink-muted">
          Not confirmed yet. We only send receipts and invoices to a confirmed email.
          <Button type="button" variant="link" onClick={send} pending={pending} pendingLabel="Sending…">Send code</Button>
        </p>
      ) : (
        <div className="flex max-w-sm flex-col gap-3 border border-line p-4">
          <Field label={`Code sent to ${email.trim().toLowerCase()}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} error={error} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={confirm} pending={pending} pendingLabel="Confirming…" disabled={code.length !== 6}>Confirm email</Button>
            <Button type="button" variant="link" onClick={send} disabled={pending}>Send a new code</Button>
          </div>
        </div>
      )}
      {error && !sent && <p role="alert" className="text-[13px] leading-5 text-error">{error}</p>}
    </div>
  )
}

export default function ProfileView({ data, children }: { data: ProfileData; children?: React.ReactNode }) {
  const [form, setForm] = useState({ fullName: data.fullName, email: data.email, birthday: data.birthday, ...data.sizes })
  const [prefs, setPrefs] = useState(data.prefs ?? { channel: "whatsapp" as "whatsapp" | "sms", picks: false, offers: false })
  const [changing, setChanging] = useState(false)
  const [saved, setSaved] = useState<string>()
  const [error, setError] = useState<string>()
  const [prefError, setPrefError] = useState<string>()
  const [pending, start] = useTransition()

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const save = () =>
    start(async () => {
      setSaved(undefined)
      setError(undefined)
      if (form.fullName.trim().length < 2) return setError("Enter your full name.")
      const r = await saveProfile({
        full_name: form.fullName.trim(),
        email: form.email.trim(),
        birthday: form.birthday,
        sizes: { top: form.top?.trim() || undefined, bottom: form.bottom?.trim() || undefined, shoe: form.shoe?.trim() || undefined },
      })
      if (!r.ok) return setError(r.message)
      setSaved("Saved.")
    })

  // Optimistic: flip at once, put it back if saving fails.
  const toggle = (k: "picks" | "offers") => {
    const next = { ...prefs, [k]: !prefs[k] }
    setPrefs(next)
    setPrefError(undefined)
    start(async () => {
      const r = await saveMessagePrefs({ [k]: next[k] })
      if (!r.ok) {
        setPrefs((p) => ({ ...p, [k]: !next[k] }))
        setPrefError(r.message)
      }
    })
  }

  // WhatsApp or SMS first for order updates (#92); the other one is the fallback.
  const pickChannel = (channel: "whatsapp" | "sms") => {
    if (channel === prefs.channel) return
    const before = prefs.channel
    setPrefs((p) => ({ ...p, channel }))
    setPrefError(undefined)
    start(async () => {
      const r = await saveMessagePrefs({ order_updates_channel: channel })
      if (!r.ok) {
        setPrefs((p) => ({ ...p, channel: before }))
        setPrefError(r.message)
      }
    })
  }

  return (
    <div className="flex max-w-[720px] flex-col gap-10" data-testid="profile-page-wrapper">
      <h1 className="font-display text-[36px] font-semibold leading-[44px]">Profile</h1>

      <section aria-labelledby="pd-h" className="flex flex-col gap-5">
        <h2 id="pd-h" className="text-[18px] font-semibold leading-7">Personal details</h2>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <Field label="Full name" autoComplete="name" value={form.fullName} onChange={set("fullName")} />
          <div className="flex flex-col gap-1.5">
            <span className="text-label uppercase text-ink-muted">Mobile number</span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[15px] leading-6">{formatMobile(data.phone)}</span>
              <span className="rounded-sm border border-success px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-success">Verified</span>
            </div>
            {changing ? (
              <ChangeNumber current={formatMobile(data.phone)} onDone={() => setChanging(false)} />
            ) : (
              <button type="button" onClick={() => setChanging(true)} className="min-h-11 self-start text-[14px] leading-5 text-ink underline">
                Change number (needs a new code)
              </button>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Field label="Email (optional)" type="email" autoComplete="email" placeholder="For invoices and receipts" value={form.email} onChange={set("email")} />
            <EmailConfirm key={form.email.trim().toLowerCase()} email={form.email} confirmed={!!data.confirmedEmail && form.email.trim().toLowerCase() === data.confirmedEmail} />
          </div>
          <Field label="Birthday (optional)" type="date" value={form.birthday} onChange={set("birthday")} max={new Date().toISOString().slice(0, 10)} />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1.5 text-label uppercase text-ink-muted">Sizes (optional)</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Tops" placeholder="e.g. M" maxLength={20} value={form.top ?? ""} onChange={set("top")} />
              <Field label="Bottoms" placeholder="e.g. 30" maxLength={20} value={form.bottom ?? ""} onChange={set("bottom")} />
              <Field label="Shoes" placeholder="e.g. UK 7" maxLength={20} value={form.shoe ?? ""} onChange={set("shoe")} />
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-[14px] leading-5 text-error">
              {error}
            </p>
          )}
          <div className="flex items-center gap-4">
            <Button type="submit" pending={pending} pendingLabel="Saving…">
              Save changes
            </Button>
            {saved && (
              <span role="status" className="text-[14px] leading-5 text-ink-muted">
                {saved}
              </span>
            )}
          </div>
        </form>
      </section>

      <section aria-labelledby="pn-h" className="flex flex-col gap-4">
        <h2 id="pn-h" className="text-[18px] font-semibold leading-7">Messages from us</h2>
        {!data.prefs ? (
          <p role="alert" className="text-[14px] leading-5 text-ink-muted">
            We couldn&apos;t load your message choices just now. Order updates still reach you. Reload the page to change them.
          </p>
        ) : null}
        {data.prefs && PREFS.map((p) => {
          const on = p.k === "orders" ? true : prefs[p.k]
          return (
            <div key={p.k} className="flex items-start justify-between gap-6 border-b border-line pb-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-[15px] font-semibold leading-6">{p.title}</span>
                <span className="text-[14px] leading-5 text-ink-muted">{p.text}</span>
                {p.k === "orders" && (
                  <fieldset className="m-0 mt-2 flex flex-wrap items-center gap-2 border-0 p-0">
                    <legend className="sr-only">Send order updates first on</legend>
                    <span aria-hidden="true" className="text-[13px] leading-5 text-ink-muted">
                      Send first on
                    </span>
                    {(["whatsapp", "sms"] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={prefs.channel === c}
                        disabled={!data.prefs}
                        onClick={() => pickChannel(c)}
                        className={`min-h-11 rounded-circle border px-4 text-[13px] font-medium leading-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60 ${prefs.channel === c ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-transparent text-ink"}`}
                      >
                        {c === "whatsapp" ? "WhatsApp" : "SMS"}
                      </button>
                    ))}
                    <span className="w-full text-[12px] leading-[18px] text-ink-muted">If one doesn&apos;t get through, we use the other.</span>
                  </fieldset>
                )}
              </div>
              <Switch on={on} locked={p.k === "orders"} label={p.title} onToggle={() => p.k !== "orders" && toggle(p.k)} />
            </div>
          )
        })}
        {prefError && (
          <p role="alert" className="text-[14px] leading-5 text-error">
            {prefError}
          </p>
        )}
      </section>

      {children}
    </div>
  )
}
