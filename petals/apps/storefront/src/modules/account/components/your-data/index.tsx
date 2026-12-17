"use client"

import { useEffect, useState, useTransition } from "react"
import { useParams, useRouter } from "next/navigation"
import { deleteMyAccount, sendDeleteCode } from "@lib/data/account-data"
import { Button, buttonClasses } from "@modules/ui/components/button"
import { Field } from "@modules/ui/components/field"

/**
 * Your data (board #39, DPDP): download everything we hold as a file, or
 * delete the account. Deleting needs a code sent to the account's number
 * and can't be undone; orders stay for tax with invoice details only.
 */
export default function YourData({ phone }: { phone: string | null }) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [step, setStep] = useState<"idle" | "confirm" | "code" | "deleted">("idle")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string>()
  const [resendIn, setResendIn] = useState(0)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const send = () =>
    start(async () => {
      setError(undefined)
      const r = await sendDeleteCode()
      if (!r.ok) return setError(r.message)
      setResendIn(r.resend_in ?? 30)
      setStep("code")
    })

  const confirm = () =>
    start(async () => {
      setError(undefined)
      const r = await deleteMyAccount(code.trim())
      if (!r.ok) return setError(r.message)
      setStep("deleted")
      router.replace(`/${countryCode}/account-deleted`)
    })

  if (step === "deleted") {
    return (
      <section aria-live="polite" className="flex flex-col gap-2" data-testid="account-deleted">
        <h2 className="text-base-semi">Your account has been deleted</h2>
        <p className="text-base-regular text-ink-muted">You’ve been signed out.</p>
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-6" data-testid="your-data">
      <div className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold leading-7">Your data</h2>
        <p className="text-base-regular text-ink-muted">
          Download a copy of everything we hold about you: profile, consents, addresses, orders and sign-ups.
        </p>
        <a href="/api/account/data" download className={buttonClasses("outline", { className: "w-fit" })}>
          Download my data
        </a>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-base-semi">Delete my account</h3>
        {step === "idle" && (
          <>
            <p className="text-base-regular text-ink-muted">
              This erases your account, addresses, saved bag and sign-ups straight away and can’t be undone. Orders
              are kept for tax law with invoice details only, no longer linked to you.
            </p>
            <Button variant="outline" className="w-fit" onClick={() => setStep("confirm")}>
              Delete my account
            </Button>
          </>
        )}
        {step === "confirm" && (
          <>
            <p className="text-base-regular">
              We’ll text a 6-digit code to {phone ?? "your mobile number"} to confirm it’s you.
            </p>
            <div className="flex gap-3">
              <Button pending={pending} pendingLabel="Sending…" onClick={send}>
                Send code
              </Button>
              <Button variant="link" onClick={() => setStep("idle")}>
                Keep my account
              </Button>
            </div>
          </>
        )}
        {step === "code" && (
          <form
            className="flex max-w-sm flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              confirm()
            }}
          >
            <Field
              label="Code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              error={error}
              hint="Deleting can't be undone."
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" pending={pending} pendingLabel="Deleting…" disabled={code.length !== 6}>
                Delete permanently
              </Button>
              <Button type="button" variant="link" disabled={resendIn > 0 || pending} onClick={send}>
                {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
              </Button>
              <Button type="button" variant="link" onClick={() => { setStep("idle"); setCode(""); setError(undefined) }}>
                Keep my account
              </Button>
            </div>
          </form>
        )}
        {error && step !== "code" && (
          <p role="alert" className="text-small-regular text-error">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}
