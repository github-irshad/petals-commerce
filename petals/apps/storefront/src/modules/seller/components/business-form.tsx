"use client"

import { FormEvent, useState } from "react"
import { Button, Field } from "@modules/ui"
import { saveBusiness } from "@lib/seller/actions"
import { BUSINESS_TYPES, GSTIN, STATES, panFromGstin, stateFromGstin, upperNoSpace } from "@lib/seller/rules"
import type { Onboarding } from "@lib/seller/types"
import { Chips, FormFeedback, Note, SelectField, StepActions, useSellerForm } from "./form-bits"
import { FormCard } from "./step-header"

export function BusinessForm({ onboarding }: { onboarding: Onboarding }) {
  const f = useSellerForm()
  const saved = onboarding.business
  const [editing, setEditing] = useState(!saved)
  const [v, setV] = useState({
    business_type: saved?.business_type ?? "",
    legal_name: saved?.legal_name ?? "",
    display_name: saved?.display_name ?? "",
    gstin: "",
    pan: "",
    city: saved?.city ?? "",
    state: saved?.state ?? "",
  })
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value })

  // GSTIN holds the PAN and the state: fill them in to save typing.
  const fromGstin = () => {
    const g = upperNoSpace(v.gstin)
    if (!GSTIN.test(g)) {
      if (g) f.setErrors((p) => ({ ...p, gstin: "Enter your 15-character GSTIN, e.g. 32ABCDE1234F1Z5." }))
      return
    }
    f.setErrors(({ gstin: _g, ...rest }) => rest)
    setV((p) => ({ ...p, gstin: g, pan: p.pan || panFromGstin(g), state: p.state || stateFromGstin(g) || "" }))
  }

  const submit = (later: boolean) => (e?: FormEvent) => {
    e?.preventDefault()
    if (!editing) return f.go(later ? "/onboarding" : "/onboarding/pickup-address")
    f.run(() => saveBusiness(v), () => f.go(later ? "/onboarding" : "/onboarding/pickup-address"))
  }

  return (
    <form onSubmit={submit(false)} noValidate className="flex flex-col gap-6">
      <FormFeedback errors={f.errors} message={f.message} />
      <FormCard intro="Start with your GSTIN. We fill in your PAN and state from it, then our team checks the details with you.">
        {!editing && saved ? (
          <div className="flex flex-col gap-3">
            <Note tone="ok">
              <strong className="font-semibold">Saved.</strong> {saved.legal_name} · GSTIN ending {saved.gstin_last4} · PAN ending {saved.pan_last4}
            </Note>
            {onboarding.editable && (
              <Button variant="link" className="self-start" onClick={() => setEditing(true)}>
                Change business details
              </Button>
            )}
          </div>
        ) : (
          <>
            <Chips
              id="business_type"
              legend="Business type"
              options={BUSINESS_TYPES}
              value={v.business_type ? [v.business_type] : []}
              onChange={([t]) => setV({ ...v, business_type: t ?? "" })}
              error={f.errors.business_type}
            />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
              <Field id="gstin" label="GSTIN" className="sm:col-span-2" autoCapitalize="characters" value={v.gstin} onChange={set("gstin")} onBlur={fromGstin} error={f.errors.gstin} hint={saved ? `Saved GSTIN ends ${saved.gstin_last4}. Enter it again to change it.` : "Your 15-character GST number. Shoppers see it on your products and invoices."} />
              <Field id="pan" label="PAN" autoCapitalize="characters" value={v.pan} onChange={set("pan")} error={f.errors.pan} hint="Must match the PAN inside your GSTIN." />
              <Field id="legal_name" label="Legal business name" value={v.legal_name} onChange={set("legal_name")} error={f.errors.legal_name} hint="As on your GST registration. Printed on invoices." />
              <Field id="display_name" label="Name on invoices" value={v.display_name} onChange={set("display_name")} error={f.errors.display_name} hint={`Shown as "Sold by". Your products still keep their own brand names.`} />
              <Field id="city" label="City" autoComplete="address-level2" value={v.city} onChange={set("city")} error={f.errors.city} />
              <SelectField id="state" label="State" options={STATES} value={v.state} onChange={set("state")} error={f.errors.state} hint="Where your GST registration is. It sets the tax on each invoice." />
            </div>
          </>
        )}
      </FormCard>
      <StepActions pending={f.pending} onSaveLater={submit(true)} />
    </form>
  )
}
