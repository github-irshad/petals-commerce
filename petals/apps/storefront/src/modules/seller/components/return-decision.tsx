"use client"

import { useRouter } from "next/navigation"
import { FormEvent, useState } from "react"
import { decideReturn } from "@lib/seller/return-actions"
import { Button } from "@modules/ui"
import { FormFeedback, useSellerForm } from "./form-bits"

const CHOICES = [
  { id: "approve", title: "Approve the return", text: "We arrange the pickup. The customer is refunded once the item is back and checked." },
  { id: "reject", title: "Reject the return", text: "Our team takes a second look before anything is final." },
] as const

/** The seller's decision on a return request (#127, design canvas "Return review"). */
export function ReturnDecision({ returnId }: { returnId: string }) {
  const router = useRouter()
  const { errors, setErrors, message, pending, run } = useSellerForm()
  const [decision, setDecision] = useState<"approve" | "reject">("approve")
  const [note, setNote] = useState("")
  const rejecting = decision === "reject"

  const submit = (e: FormEvent) => {
    e.preventDefault()
    run(() => decideReturn(returnId, decision, note), () => router.refresh())
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormFeedback errors={errors} message={message} />
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2.5 text-label uppercase">Your decision</legend>
        {CHOICES.map((c) => (
          <label
            key={c.id}
            className={`flex cursor-pointer items-start gap-3 border bg-surface-0 p-3.5 text-[14px] leading-5 focus-within:outline focus-within:outline-2 focus-within:outline-ink ${decision === c.id ? "border-ink" : "border-line"}`}
          >
            <input
              type="radio"
              name="decision"
              value={c.id}
              checked={decision === c.id}
              onChange={() => {
                setDecision(c.id)
                setErrors({})
              }}
              className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-ink"
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">{c.title}</span>
              <span className="text-[13px] text-ink-muted">{c.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {rejecting && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="note" className="text-label uppercase text-ink-muted">
            Reason the customer will see (required)
          </label>
          <textarea
            id="note"
            rows={3}
            maxLength={500}
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={errors.note ? "note-error note-hint" : "note-hint"}
            className={`rounded-sm border bg-surface-0 px-3.5 py-2.5 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${errors.note ? "border-error" : "border-line-strong"}`}
          />
          {errors.note && (
            <p id="note-error" className="text-body-s text-error">
              {errors.note}
            </p>
          )}
          <p id="note-hint" className="text-[12px] leading-[18px] text-ink-muted">
            Rejected returns go to our team for a second look. The customer can still ask us to review.
          </p>
        </div>
      )}
      <Button type="submit" pending={pending} pendingLabel="Sending…" className="sm:self-start">
        {rejecting ? "Reject return" : "Approve return"}
      </Button>
    </form>
  )
}
