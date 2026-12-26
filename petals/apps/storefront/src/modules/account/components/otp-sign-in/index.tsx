"use client"

import { useParams, useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { finishSignup, sendSignInCode, verifySignInCode } from "@lib/data/otp-auth"
import { normaliseMobile } from "@lib/seller/rules"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Field, Icon } from "@modules/ui"
import { Turnstile } from "@modules/seller/components/turnstile"

/*
 * Sign in or create an account with a mobile number and a one-time code
 * (board #33, design canvas "Account"): number → 6-digit code → (first time
 * only) a little about you. No passwords.
 */

type Step = "phone" | "code" | "signup"
const btn = "min-h-12 w-full bg-ink px-6 text-button uppercase text-surface-100 disabled:opacity-60 sm:w-auto"

function Alert({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="flex items-start gap-1.5 text-body-s text-error">
      <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

function Check({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-body-s">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-ink" />
      <span>{children}</span>
    </label>
  )
}

/**
 * `variant="checkout"`: step 1 of checkout (#173). No page heading, and the
 * shopper stays on checkout once signed in (their bag moves to the account).
 */
export default function OtpSignIn({ variant = "page" }: { variant?: "page" | "checkout" } = {}) {
  const inCheckout = variant === "checkout"
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [step, setStep] = useState<Step>("phone")
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [ticket, setTicket] = useState("")
  const [token, setToken] = useState("")
  const [reset, setReset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wait, setWait] = useState(0)
  const [form, setForm] = useState({ full_name: "", email: "", adult: false, privacy: false, whatsapp_updates: false })
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])
  useEffect(() => {
    if (step === "code") codeRef.current?.focus()
  }, [step])

  const digits = phone.replace(/\D/g, "").slice(-10)
  const shown = `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`

  const send = async () => {
    setError(null)
    if (!/^[6-9]\d{9}$/.test(normaliseMobile(phone))) return setError("Enter a 10-digit Indian mobile number.")
    setBusy(true)
    const r = await sendSignInCode(phone, token)
    setBusy(false)
    setReset((n) => n + 1)
    setToken("")
    if (!r.ok) return setError(r.message)
    setWait(r.resend_in ?? 30)
    setStep("code")
  }

  // Back to where a signed-out shopper came from (e.g. the product they saved, #165), else the account.
  const done = (redirect?: string | null) => {
    if (inCheckout) {
      router.replace(`/${countryCode}/checkout`)
      router.refresh()
      return
    }
    router.push(redirect || `/${countryCode}/account`)
    router.refresh()
  }

  const verify = async () => {
    setError(null)
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.")
    setBusy(true)
    const r = await verifySignInCode(phone, code)
    setBusy(false)
    if (!r.ok) {
      setCode("")
      return setError(r.message)
    }
    if (r.next === "signup") {
      setTicket(r.ticket ?? "")
      setStep("signup")
    } else done(r.redirect)
  }

  const create = async () => {
    setError(null)
    setBusy(true)
    const r = await finishSignup({ ticket, ...form })
    setBusy(false)
    if (!r.ok) {
      if (/timed out/i.test(r.message)) {
        setStep("phone")
        setCode("")
      }
      return setError(r.message)
    }
    done(r.redirect)
  }

  const kicker = step === "signup" ? "New here · last step" : step === "code" ? "Step 2 of 2" : "Sign in or create an account"
  const title = step === "signup" ? "A little about you" : step === "code" ? "Enter the code" : "Welcome to Selected by Mike"
  const text =
    step === "signup"
      ? "Your number is verified. We only ask this once, the first time you sign in."
      : step === "code"
        ? `We sent a 6-digit code by SMS to ${shown}.`
        : "Use your mobile number. No password to remember: we send a one-time code every time you sign in."

  return (
    <section className={inCheckout ? "flex w-full max-w-[420px] flex-col gap-4 pt-5" : "mx-auto flex w-full max-w-[440px] flex-col gap-6 px-4 py-12 sm:py-16"}>
      {inCheckout ? (
        step !== "phone" && <p className="m-0 text-body-s text-ink-muted">{step === "signup" ? "Your number is verified. Tell us your name to finish." : text}</p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-label uppercase text-ink-muted">{kicker}</p>
          <h1 className="font-display text-display-l-phone sm:text-display-l">{title}</h1>
          <p className="text-body text-ink-muted">{text}</p>
        </div>
      )}

      {step === "phone" && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
          className="flex flex-col gap-4"
        >
          <Field
            id="lg-ph"
            label="Mobile number"
            prefix="+91"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="10-digit mobile number"
            maxLength={14}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={error ?? undefined}
            hint={inCheckout ? "We'll send a one-time code to confirm it's you, plus order updates by SMS." : undefined}
          />
          <Turnstile onToken={setToken} resetKey={reset} />
          <button type="submit" disabled={busy} className={btn}>
            {busy ? "Sending…" : "Send code"}
          </button>
          <p className="text-body-s text-ink-muted">
            New here? The same code creates your account. By continuing you agree to the{" "}
            <LocalizedClientLink href="/terms" className="text-ink underline underline-offset-2">
              Terms
            </LocalizedClientLink>{" "}
            and{" "}
            <LocalizedClientLink href="/privacy" className="text-ink underline underline-offset-2">
              Privacy policy
            </LocalizedClientLink>
            .
          </p>
        </form>
      )}

      {step === "code" && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            verify()
          }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="lg-code" className="text-label uppercase text-ink-muted">
              6-digit code
            </label>
            <input
              id="lg-code"
              ref={codeRef}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "lg-code-e" : undefined}
              className="h-14 w-full rounded-sm border border-line-strong bg-surface-0 px-4 text-center font-mono text-[24px] tracking-[0.5em] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
            />
            {error && <Alert id="lg-code-e">{error}</Alert>}
          </div>
          <button type="submit" disabled={busy} className={btn}>
            {busy ? "Checking…" : inCheckout ? "Verify and continue to address" : "Verify and continue"}
          </button>
          <div className="flex flex-wrap items-center justify-between gap-3 text-body-s">
            {wait > 0 ? (
              <span className="text-ink-muted" aria-live="polite">
                Resend code in 0:{String(wait).padStart(2, "0")}
              </span>
            ) : (
              <button type="button" onClick={send} disabled={busy} className="min-h-11 underline underline-offset-2">
                Resend code
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setStep("phone")
                setCode("")
                setError(null)
              }}
              className="min-h-11 underline underline-offset-2"
            >
              Change number
            </button>
          </div>
          <p className="text-body-s text-ink-muted">Didn&apos;t get it? Check the number, wait for the timer, then resend. After 3 wrong tries we&apos;ll ask you to wait 15 minutes.</p>
        </form>
      )}

      {step === "signup" && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
          className="flex flex-col gap-4"
        >
          <Field id="su-n" label="Full name" autoComplete="name" placeholder="As you'd like it on your orders" maxLength={120} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <Field id="su-e" type="email" label="Email (optional)" autoComplete="email" placeholder="For invoices and receipts" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <div className="flex flex-col">
            <Check on={form.adult} onChange={(v) => setForm({ ...form, adult: v })}>
              I&apos;m 18 or older
            </Check>
            <Check on={form.privacy} onChange={(v) => setForm({ ...form, privacy: v })}>
              I agree to the{" "}
              <LocalizedClientLink href="/terms" className="underline underline-offset-2">
                Terms
              </LocalizedClientLink>{" "}
              and the{" "}
              <LocalizedClientLink href="/privacy" className="underline underline-offset-2">
                Privacy policy
              </LocalizedClientLink>
              , and to Selected by Mike using my details to run my account and orders
            </Check>
            <Check on={form.whatsapp_updates} onChange={(v) => setForm({ ...form, whatsapp_updates: v })}>
              Send order updates on WhatsApp too
            </Check>
          </div>
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={busy} className={btn}>
            {busy ? "Creating…" : "Create account"}
          </button>
          <p className="text-body-s text-ink-muted">You can add a birthday and sizes later in your profile.</p>
        </form>
      )}
    </section>
  )
}
