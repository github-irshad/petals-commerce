"use client"

import { useEffect, useId, useRef, useState } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { markFaqOpened, type HelpFaq, type HelpTipText } from "@lib/seller/help"

/*
 * Help in Seller Centre (board #112): a "?" button that opens a short
 * explanation next to a field, and the questions for the page. The text
 * comes from the admin's Help texts, so it changes without a deploy.
 */

export function HelpTip({ tip }: { tip?: HelpTipText }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", close)
    document.addEventListener("keydown", close)
    return () => {
      document.removeEventListener("mousedown", close)
      document.removeEventListener("keydown", close)
    }
  }, [open])
  if (!tip) return null
  return (
    <span ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`What is ${tip.title}?`}
        onClick={() => setOpen(!open)}
        className="-my-2.5 inline-flex h-11 w-9 items-center justify-center align-middle focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full border border-ink-muted text-[11px] font-semibold leading-none text-ink">
          ?
        </span>
      </button>
      {open && (
        <span
          id={id}
          role="note"
          className="mt-2 block max-w-[28rem] border border-ink bg-surface-0 p-3 text-left text-body-s normal-case tracking-normal text-ink"
        >
          <span className="block pb-1 font-semibold">{tip.title}</span>
          {tip.body}
        </span>
      )}
    </span>
  )
}

export function FaqList({ faqs, headingLevel = 2 }: { faqs: HelpFaq[]; headingLevel?: 2 | 3 }) {
  const [counted, setCounted] = useState<Set<string>>(new Set())
  return (
    <div className="border-t border-line">
      {faqs.map((f) => (
        <details
          key={f.id}
          className="group border-b border-line"
          onToggle={(e) => {
            if ((e.currentTarget as HTMLDetailsElement).open && !counted.has(f.id)) {
              setCounted(new Set(counted).add(f.id))
              markFaqOpened(f.id).catch(() => undefined)
            }
          }}
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 py-2 text-body-s font-medium [&::-webkit-details-marker]:hidden">
            {headingLevel === 3 ? <h3 className="font-medium">{f.question}</h3> : <span>{f.question}</span>}
            <span aria-hidden="true" className="text-[18px] font-normal group-open:hidden">
              +
            </span>
            <span aria-hidden="true" className="hidden text-[18px] font-normal group-open:inline">
              −
            </span>
          </summary>
          <p className="whitespace-pre-line pb-4 text-body-s text-ink-muted">{f.answer}</p>
        </details>
      ))}
    </div>
  )
}

/** The questions for one Seller Centre page, with a link to the Help page. */
export function PageFaqs({ faqs }: { faqs: HelpFaq[] }) {
  if (!faqs.length) return null
  return (
    <section aria-labelledby="page-faqs" className="mt-4 flex max-w-[920px] flex-col gap-3">
      <h2 id="page-faqs" className="text-label uppercase">
        Questions about this page
      </h2>
      <FaqList faqs={faqs} />
      <p className="text-body-s text-ink-muted">
        Still need help?{" "}
        <LocalizedClientLink href="/seller/help" className="text-ink underline underline-offset-2">
          Search all answers or contact seller support
        </LocalizedClientLink>
      </p>
    </section>
  )
}
