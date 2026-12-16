"use client"

import { useState } from "react"
import { confirmNewsletter, unsubscribeNewsletter } from "@lib/data/newsletter"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses } from "@modules/ui"

const TEXT = {
  confirm: {
    title: "Confirm your weekly picks",
    intro: "One email a week with what Mike picked. No daily sale emails.",
    button: "Confirm my sign-up",
    done: "You're in. Mike's picks will arrive once a week.",
    invalid: "This link has expired or was already used. Sign up again from the homepage and we'll send a new one.",
  },
  unsubscribe: {
    title: "Unsubscribe from weekly picks",
    intro: "You'll stop getting Mike's weekly email.",
    button: "Unsubscribe",
    done: "You're unsubscribed. You won't get the weekly picks any more.",
    invalid: "This unsubscribe link isn't valid. Use the link in the latest email from us.",
  },
}

/**
 * Newsletter confirm and unsubscribe (board #94). The shopper presses a
 * button: opening the emailed link alone does nothing, so mail scanners
 * that visit links can't sign anyone up or out.
 */
export function NewsletterAction({ kind, token }: { kind: "confirm" | "unsubscribe"; token: string }) {
  const t = TEXT[kind]
  const [state, setState] = useState<"idle" | "busy" | "done" | "invalid" | "error">(token ? "idle" : "invalid")
  const go = async () => {
    setState("busy")
    const r = kind === "confirm" ? await confirmNewsletter(token) : await unsubscribeNewsletter(token)
    setState(r === "confirmed" || r === "done" ? "done" : r)
  }
  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-5 px-4 py-16 sm:px-8">
      <h1 className="font-display text-display-l-phone sm:text-display-l">{t.title}</h1>
      {state === "done" ? (
        <p role="status" className="text-body-l">
          {t.done}
        </p>
      ) : state === "invalid" ? (
        <p role="alert" className="text-body-l">
          {t.invalid}
        </p>
      ) : (
        <>
          <p className="text-body-l text-ink-muted">{t.intro}</p>
          <button type="button" onClick={go} disabled={state === "busy"} className={`${buttonClasses("primary")} self-start disabled:opacity-60`}>
            {state === "busy" ? "One moment…" : t.button}
          </button>
          {state === "error" && (
            <p role="alert" className="text-body-s text-error">
              We couldn&apos;t do that just now. Please try again.
            </p>
          )}
        </>
      )}
      <LocalizedClientLink href="/" className="text-body-s underline underline-offset-2">
        Back to the shop
      </LocalizedClientLink>
    </div>
  )
}
