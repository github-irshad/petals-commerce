"use client"

import { FormEvent, useState } from "react"
import { Button, Field } from "@modules/ui"
import { saveBank } from "@lib/seller/actions"
import type { Onboarding } from "@lib/seller/types"
import { FormFeedback, Note, StepActions, useSellerForm } from "./form-bits"
import { FormCard } from "./step-header"

export function BankForm({ onboarding }: { onboarding: Onboarding }) {
  const f = useSellerForm()
  const saved = onboarding.bank
  const [editing, setEditing] = useState(!saved)
  const [v, setV] = useState({ account_holder: saved?.account_holder ?? "", account_number: "", confirm_account_number: "", ifsc: saved?.ifsc ?? "" })
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value })

  const submit = (later: boolean) => (e?: FormEvent) => {
    e?.preventDefault()
    const next = later ? "/onboarding" : "/onboarding/documents"
    if (!editing) return f.go(next)
    f.run(() => saveBank(v), () => f.go(next))
  }

  return (
    <form onSubmit={submit(false)} noValidate className="flex flex-col gap-6">
      <FormFeedback errors={f.errors} message={f.message} />
      <FormCard intro="Payouts go to this account. It must be in the name of the business or its owner.">
        {!editing && saved ? (
          <div className="flex flex-col gap-3">
            <Note tone="ok">
              <strong className="font-semibold">Saved.</strong> {saved.account_holder} · account ending {saved.account_last4} · {saved.ifsc}
            </Note>
            {onboarding.editable && (
              <Button variant="link" className="self-start" onClick={() => setEditing(true)}>
                Use a different account
              </Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field id="account_holder" label="Account holder name" className="sm:col-span-2" value={v.account_holder} onChange={set("account_holder")} error={f.errors.account_holder} hint="Exactly as the bank has it." />
            <Field id="account_number" label="Account number" inputMode="numeric" autoComplete="off" value={v.account_number} onChange={set("account_number")} error={f.errors.account_number} />
            <Field id="confirm_account_number" label="Re-enter account number" inputMode="numeric" autoComplete="off" value={v.confirm_account_number} onChange={set("confirm_account_number")} onPaste={(e) => e.preventDefault()} error={f.errors.confirm_account_number} />
            <Field id="ifsc" label="IFSC" autoCapitalize="characters" value={v.ifsc} onChange={set("ifsc")} error={f.errors.ifsc} hint="11 characters, printed on your cheque book." />
          </div>
        )}
        <Note>
          <strong className="font-semibold">How we check it.</strong> Our team confirms the account with you before your first payout. Changing it later pauses payouts until it is checked again.
        </Note>
      </FormCard>
      <StepActions back={() => f.go("/onboarding/pickup-address")} pending={f.pending} onSaveLater={submit(true)} />
    </form>
  )
}
