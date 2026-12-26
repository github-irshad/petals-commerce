"use client"

import { useRouter } from "next/navigation"
import { FormEvent, useState } from "react"
import { sendAppeal } from "@lib/seller/performance-actions"
import { Button } from "@modules/ui"
import { FormFeedback, useSellerForm } from "./form-bits"

/** Appeal against the step in force (#129). One per step, so it says so first. */
export function AppealForm({ actionId }: { actionId: string }) {
  const f = useSellerForm()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  if (!open) {
    return (
      <Button variant="outline" className="self-start" onClick={() => setOpen(true)}>
        Appeal this
      </Button>
    )
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    f.run(() => sendAppeal({ action_id: actionId, text }), () => router.refresh())
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      <FormFeedback errors={f.errors} message={f.message} />
      <label htmlFor="appeal_text" className="text-label uppercase text-ink-muted">
        What went wrong, and what will you change?
      </label>
      <textarea
        id="appeal_text"
        rows={5}
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-invalid={f.errors.appeal_text ? true : undefined}
        aria-describedby="appeal_hint"
        className="w-full rounded-sm border border-line-strong bg-surface-0 p-4 text-body focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      />
      <p id="appeal_hint" className={f.errors.appeal_text ? "text-body-s text-error" : "text-body-s text-ink-muted"}>
        {f.errors.appeal_text ?? "You can appeal each step once. Our team answers within 3 working days."}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={f.pending} pendingLabel="Sending…">
          Send appeal
        </Button>
        <Button variant="outline" onClick={() => setOpen(false)} disabled={f.pending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
