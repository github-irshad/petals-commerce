"use client"

import { useState } from "react"
import { sendProductRequest } from "@lib/data/product-request"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, Field } from "@modules/ui"
import { Turnstile } from "@modules/seller/components/turnstile"

/** Request a product (board #95): what the shopper was looking for, saved for Mike to look into. */
export function RequestProductForm({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery)
  const [details, setDetails] = useState("")
  const [email, setEmail] = useState("")
  const [token, setToken] = useState("")
  const [reset, setReset] = useState(0)
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle")
  const [error, setError] = useState<string | null>(null)

  if (state === "sent") {
    return (
      <div role="status" className="flex flex-col gap-4">
        <p className="text-body-l">Thanks. Mike will look for &ldquo;{query.trim()}&rdquo;. If he finds something worth adding, it&apos;ll be in the shop{email.trim() ? " and we may let you know" : ""}.</p>
        <LocalizedClientLink href="/store" className={`${buttonClasses("primary")} self-start`}>
          Keep shopping
        </LocalizedClientLink>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (query.trim().length < 2) return setError("Tell us what you're looking for.")
    setState("sending")
    const r = await sendProductRequest({ query, details, email }, token).catch(() => ({ ok: false, message: "Something went wrong. Please try again." }))
    setReset((n) => n + 1)
    setToken("")
    if (r.ok) setState("sent")
    else {
      setState("idle")
      setError(r.message ?? "Something went wrong. Please try again.")
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Field id="rq-query" label="What are you looking for?" required maxLength={120} value={query} onChange={(e) => setQuery(e.target.value)} error={error && query.trim().length < 2 ? error : undefined} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="rq-details" className="text-label uppercase text-ink-muted">
          Anything else? (optional)
        </label>
        <textarea
          id="rq-details"
          rows={4}
          maxLength={500}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Brand, colour, size, budget…"
          className="w-full rounded-sm border border-line-strong bg-surface-0 px-4 py-3 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        />
      </div>
      <Field id="rq-email" type="email" autoComplete="email" label="Email (optional)" hint="Only to tell you if we add it. Nothing else." maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
      <Turnstile onToken={setToken} resetKey={reset} />
      {error && !(query.trim().length < 2) && (
        <p role="alert" className="text-body-s text-error">
          {error}
        </p>
      )}
      <button type="submit" disabled={state === "sending"} className={`${buttonClasses("primary")} self-start disabled:opacity-60`}>
        {state === "sending" ? "Sending…" : "Send request"}
      </button>
    </form>
  )
}
