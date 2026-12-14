"use client"

import { useEffect, useRef, useState } from "react"
import { searchSellerHelp, type HelpFaq } from "@lib/seller/help"
import { FaqList } from "./help"

/** Search the seller FAQs (board #112). Searches that find nothing are counted for the admin. */
export function HelpSearch({ supportEmail }: { supportEmail: string | null }) {
  const [q, setQ] = useState("")
  const [state, setState] = useState<{ q: string; faqs: HelpFaq[]; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) {
      setState(null)
      return
    }
    const n = ++seq.current
    const t = setTimeout(async () => {
      setBusy(true)
      const r = await searchSellerHelp(query).catch(() => ({ ok: false, faqs: [] as HelpFaq[], message: "We couldn't search right now. Please try again." }))
      if (n !== seq.current) return
      setBusy(false)
      setState({ q: query, faqs: r.faqs, error: r.ok ? undefined : r.message })
    }, 400)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div className="flex flex-col gap-3">
      <form role="search" onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-1.5">
        <label htmlFor="help-q" className="text-label uppercase text-ink-muted">
          Search help
        </label>
        <input
          id="help-q"
          type="search"
          value={q}
          maxLength={80}
          placeholder='Try "TCS", "batch" or "photos"'
          onChange={(e) => setQ(e.target.value)}
          className="h-12 w-full rounded-sm border border-line-strong bg-surface-0 px-4 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        />
      </form>
      <div aria-live="polite" className="flex flex-col gap-2">
        {busy && <p className="text-body-s text-ink-muted">Searching…</p>}
        {!busy && state?.error && <p className="text-body-s text-error">{state.error}</p>}
        {!busy && state && !state.error && state.faqs.length > 0 && (
          <>
            <p className="text-body-s text-ink-muted">
              {state.faqs.length} {state.faqs.length === 1 ? "answer" : "answers"} for &ldquo;{state.q}&rdquo;
            </p>
            <FaqList faqs={state.faqs} />
          </>
        )}
        {!busy && state && !state.error && state.faqs.length === 0 && (
          <p className="text-body-s">
            No answers for &ldquo;{state.q}&rdquo; yet. Try other words, or{" "}
            {supportEmail ? (
              <a href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Seller question: ${state.q}`)}`} className="underline underline-offset-2">
                write to seller support
              </a>
            ) : (
              "write to seller support"
            )}
            .
          </p>
        )}
      </div>
    </div>
  )
}
