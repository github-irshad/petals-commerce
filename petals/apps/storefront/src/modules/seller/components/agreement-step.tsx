"use client"

import { FormEvent, ReactNode, useState } from "react"
import { Field, Icon } from "@modules/ui"
import { acceptAgreement } from "@lib/seller/actions"
import type { AgreementView } from "@lib/seller/types"
import { FormFeedback, Note, StepActions, useSellerForm } from "./form-bits"
import { FormCard } from "./step-header"

/**
 * Shows our agreement text. It's our own content, but it is still rendered
 * as plain text blocks (headings, paragraphs), never as HTML.
 */
function AgreementText({ content }: { content: string }) {
  const blocks: ReactNode[] = []
  content.split(/\n{2,}/).forEach((raw, i) => {
    const block = raw.trim()
    if (!block) return
    if (block.startsWith("## ")) blocks.push(<h3 key={i} className="mt-4 text-body font-semibold">{block.slice(3)}</h3>)
    else if (block.startsWith("# ")) blocks.push(<h2 key={i} className="font-display text-heading-s">{block.slice(2)}</h2>)
    else blocks.push(<p key={i} className="text-body-s text-ink">{block.replace(/\n/g, " ")}</p>)
  })
  return (
    <div tabIndex={0} aria-label="Seller agreement" className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto border border-line bg-surface-100 p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
      {blocks}
    </div>
  )
}

export function AgreementStep({ view, resubmit }: { view: AgreementView; resubmit: boolean }) {
  const f = useSellerForm()
  const [agree, setAgree] = useState(false)
  const [name, setName] = useState("")
  const a = view.agreement!

  const submit = (e: FormEvent) => {
    e.preventDefault()
    f.run(() => acceptAgreement({ version: a.version, signed_name: name, agree }), () => f.go("/onboarding"))
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <FormFeedback errors={f.errors} message={f.message} />
      <FormCard
        intro={
          resubmit
            ? `We've updated the seller agreement to version ${a.version}. Please read it and accept it to keep selling.`
            : "Please read the agreement. Accepting it sends your application to our team for review."
        }
      >
        <AgreementText content={a.content} />
        {view.signed && (
          <Note>
            You accepted version {view.signed.version} on {new Date(view.signed.signed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.
          </Note>
        )}
        <label id="agree" className="flex min-h-11 items-start gap-3 text-body-s">
          <input
            type="checkbox"
            checked={agree}
            onChange={(e) => {
              setAgree(e.target.checked)
              if (f.errors.agree) f.setErrors(({ agree: _a, ...rest }) => rest)
            }}
            className="mt-0.5 h-5 w-5 accent-ink"
            aria-invalid={!!f.errors.agree}
          />
          <span>
            I have read the seller agreement (version {a.version}) and agree to it on behalf of my business. I confirm I am allowed to sign for it.
          </span>
        </label>
        {f.errors.agree && (
          <p className="-mt-3 flex items-start gap-1 text-body-s text-error">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>{f.errors.agree}</span>
          </p>
        )}
        <Field
          id="signed_name"
          label="Your full name (signature)"
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (f.errors.signed_name) f.setErrors(({ signed_name: _s, ...rest }) => rest)
          }}
          error={f.errors.signed_name}
          hint="We record your name, the time and the exact version you accepted."
        />
      </FormCard>
      <StepActions
        back={resubmit ? undefined : () => f.go("/onboarding/documents")}
        pending={f.pending}
        continueLabel={resubmit ? "Accept agreement" : "Accept and send application"}
      />
    </form>
  )
}
