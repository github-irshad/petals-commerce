"use client"

import { useState } from "react"
import { subscribeNewsletter } from "@lib/data/newsletter"
import { Turnstile } from "@modules/seller/components/turnstile"

/** Weekly picks sign-up on the homepage (board #94). Double opt-in: we email a confirm link. No daily sale emails. */
export function NewsletterSignup() {
  const [email, setEmail] = useState("")
  const [token, setToken] = useState("")
  const [reset, setReset] = useState(0)
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setState("sending")
    const r = await subscribeNewsletter(email, token).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }))
    setReset((n) => n + 1)
    setToken("")
    if (r.ok) setState("sent")
    else {
      setState("idle")
      setError(r.message ?? "Something went wrong. Please try again.")
    }
  }

  return (
    <section aria-labelledby="nl-h" className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 lg:px-12 lg:py-16">
      <div className="flex flex-col gap-5 border border-line bg-surface-0 p-6 sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12">
        <div className="flex max-w-[520px] flex-col gap-2">
          <p className="text-label uppercase text-ink-muted">Weekly picks</p>
          <h2 id="nl-h" className="font-display text-heading-s sm:text-heading">
            Mike&apos;s picks, once a week
          </h2>
          <p className="text-body-s text-ink-muted">One email a week with what made the cut. No daily sale emails. Unsubscribe any time.</p>
        </div>
        {state === "sent" ? (
          <p role="status" className="max-w-[420px] text-body">
            Almost done: we&apos;ve emailed a link to <span className="font-medium">{email.trim()}</span>. Click it to confirm.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="flex w-full max-w-[460px] flex-col gap-3">
            <label htmlFor="nl-email" className="text-label uppercase text-ink-muted">
              Email
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="nl-email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "nl-error" : undefined}
                className="h-12 min-w-0 flex-1 rounded-sm border border-line-strong bg-surface-0 px-4 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
              />
              <button type="submit" disabled={state === "sending"} className="h-12 shrink-0 bg-ink px-6 text-button uppercase text-surface-100 disabled:opacity-60">
                {state === "sending" ? "Sending…" : "Sign up"}
              </button>
            </div>
            <Turnstile onToken={setToken} resetKey={reset} />
            {error && (
              <p id="nl-error" role="alert" className="text-body-s text-error">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  )
}
