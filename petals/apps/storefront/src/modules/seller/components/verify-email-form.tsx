"use client"

import { FormEvent, useEffect, useRef, useState } from "react"
import { Button, Field } from "@modules/ui"
import { sendEmailCode, verifyEmailCode } from "@lib/seller/actions"
import { FormFeedback, Note, useSellerForm } from "./form-bits"

const RESEND_SECONDS = 60

/** Enter the 6-digit code we emailed (#201). Sends the first code on its own. */
export function VerifyEmailForm({ email }: { email: string }) {
  const f = useSellerForm()
  const [code, setCode] = useState("")
  const [wait, setWait] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const sentOnce = useRef(false)

  useEffect(() => {
    if (wait <= 0) return
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000)
    return () => window.clearTimeout(t)
  }, [wait])

  const send = async (auto = false) => {
    setNotice(null)
    const r = await sendEmailCode()
    if (r.sessionExpired) return f.go("/login?expired=1")
    if (r.ok) {
      setNotice(`We sent a 6-digit code to ${r.sentTo ?? email}. It works for 10 minutes.`)
      setWait(RESEND_SECONDS)
    } else if (!(auto && /in a minute/i.test(r.message ?? ""))) {
      setNotice(r.message ?? "We couldn't send the code. Try again.")
      if (/in a minute/i.test(r.message ?? "")) setWait(RESEND_SECONDS)
    } else {
      setNotice(`We sent a 6-digit code to ${email}. It works for 10 minutes.`)
      setWait(RESEND_SECONDS)
    }
  }

  useEffect(() => {
    if (sentOnce.current) return
    sentOnce.current = true
    void send(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    f.run(() => verifyEmailCode({ code }), () => f.go("/onboarding/business"))
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormFeedback errors={f.errors} message={f.message} />
      {notice && <Note>{notice}</Note>}
      <Field
        id="code"
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => {
          setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
          if (f.errors.code) f.setErrors({})
        }}
        error={f.errors.code}
      />
      <Button type="submit" fullWidth pending={f.pending} pendingLabel="Checking…">
        Confirm email
      </Button>
      <p className="text-body-s text-ink-muted">
        No email? Check spam, or{" "}
        <button
          type="button"
          disabled={wait > 0}
          onClick={() => void send()}
          className="min-h-11 text-ink underline underline-offset-2 disabled:text-ink-muted disabled:no-underline"
        >
          {wait > 0 ? `send a new code in ${wait}s` : "send a new code"}
        </button>
        .
      </p>
    </form>
  )
}
