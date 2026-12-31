"use client"

import { FormEvent, useState } from "react"
import { Field } from "@modules/ui"
import { savePickupAddress } from "@lib/seller/actions"
import type { AddressInput } from "@lib/seller/clean"
import { STATES } from "@lib/seller/rules"
import type { Address, Onboarding } from "@lib/seller/types"
import { FormFeedback, SelectField, StepActions, useSellerForm } from "./form-bits"
import { FormCard } from "./step-header"

export const emptyAddress: AddressInput = { contact_name: "", phone: "", address_1: "", address_2: "", landmark: "", city: "", state: "", pincode: "" }
export const fromSaved = (a: Address | null): AddressInput =>
  a ? { ...a, address_2: a.address_2 ?? "", landmark: a.landmark ?? "" } : { ...emptyAddress }

export function AddressFields({
  prefix,
  value,
  onChange,
  errors,
}: {
  prefix: string
  value: AddressInput
  onChange: (v: AddressInput) => void
  errors: Record<string, string>
}) {
  const set = (k: keyof AddressInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...value, [k]: e.target.value })
  const id = (k: string) => `${prefix}${k}`
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
      <Field id={id("contact_name")} label="Contact name" value={value.contact_name} onChange={set("contact_name")} error={errors[id("contact_name")]} />
      <Field id={id("phone")} label="Phone" prefix="+91" inputMode="tel" value={value.phone} onChange={set("phone")} error={errors[id("phone")]} />
      <Field id={id("address_1")} label="Building and street" className="sm:col-span-2" autoComplete="address-line1" value={value.address_1} onChange={set("address_1")} error={errors[id("address_1")]} />
      <Field id={id("address_2")} label="Area (optional)" autoComplete="address-line2" value={value.address_2 ?? ""} onChange={set("address_2")} />
      <Field id={id("landmark")} label="Landmark (optional)" value={value.landmark ?? ""} onChange={set("landmark")} />
      <Field id={id("city")} label="City" autoComplete="address-level2" value={value.city} onChange={set("city")} error={errors[id("city")]} />
      <Field id={id("pincode")} label="Pincode" inputMode="numeric" autoComplete="postal-code" value={value.pincode} onChange={set("pincode")} error={errors[id("pincode")]} />
      <SelectField id={id("state")} label="State" className="sm:col-span-2" options={STATES} value={value.state} onChange={set("state")} error={errors[id("state")]} />
    </div>
  )
}

export function PickupForm({ onboarding }: { onboarding: Onboarding }) {
  const f = useSellerForm()
  const [pickup, setPickup] = useState(fromSaved(onboarding.pickup_address))
  const [separate, setSeparate] = useState(!!onboarding.registered_address)
  const [registered, setRegistered] = useState(fromSaved(onboarding.registered_address))

  const submit = (later: boolean) => (e?: FormEvent) => {
    e?.preventDefault()
    f.run(
      () => savePickupAddress({ pickup, registered: separate ? registered : null }),
      () => f.go(later ? "/onboarding" : "/onboarding/bank")
    )
  }

  return (
    <form onSubmit={submit(false)} noValidate className="flex flex-col gap-6">
      <FormFeedback errors={f.errors} message={f.message} />
      <FormCard intro="The courier picks up your orders here. It also appears as the return address. Consumer law asks us to show shoppers your business address: the registered one if you add it below, otherwise this one.">
        <AddressFields prefix="pickup_" value={pickup} onChange={setPickup} errors={f.errors} />
        <label className="flex min-h-11 items-center gap-3 text-body-s">
          <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} className="h-5 w-5 accent-ink" />
          My registered business address is different
        </label>
        {separate && (
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <p className="text-label uppercase text-ink-muted">Registered address</p>
            <AddressFields prefix="registered_" value={registered} onChange={setRegistered} errors={f.errors} />
          </div>
        )}
      </FormCard>
      <StepActions back={() => f.go("/onboarding/business")} pending={f.pending} onSaveLater={submit(true)} />
    </form>
  )
}
