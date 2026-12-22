"use client"

import { useState, useTransition } from "react"
import { removeAddress, saveAddress, setDefaultAddress, type AddressInput } from "@lib/data/account-addresses"
import { MOBILE, PINCODE, STATES } from "@lib/seller/rules"
import { Button } from "@modules/ui/components/button"
import { Field } from "@modules/ui/components/field"
import { FormErrorSummary, type FormError } from "@modules/ui/components/form-error-summary"
import { EmptyState } from "@modules/ui/components/states"
import { clx } from "@modules/ui/components/clx"
import { formatMobile } from "../account-hub-nav"

/*
 * Saved addresses (board #164, design: Account › Addresses): cards with a
 * label and a Default tag; Edit, Set as default, Remove (with a confirm).
 * The add/edit form shows an error summary and inline errors. Indian
 * addresses only; the backend checks every field again.
 */
export type SavedAddress = {
  id: string
  address_name: string | null
  first_name: string | null
  last_name: string | null
  phone: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  province: string | null
  postal_code: string | null
  is_default_shipping: boolean
}

export const stateName = (code?: string | null) => STATES.find(([c]) => c === code)?.[1] ?? code ?? ""
export const blankAddress: AddressInput = { address_name: "Home", first_name: "", last_name: "", phone: "", address_1: "", address_2: "", city: "", province: "", postal_code: "", is_default_shipping: false }

function toInput(a: SavedAddress): AddressInput {
  return {
    address_name: a.address_name ?? "",
    first_name: a.first_name ?? "",
    last_name: a.last_name ?? "",
    phone: (a.phone ?? "").replace(/^\+91/, ""),
    address_1: a.address_1 ?? "",
    address_2: a.address_2 ?? "",
    city: a.city ?? "",
    province: a.province ?? "",
    postal_code: a.postal_code ?? "",
    is_default_shipping: a.is_default_shipping,
  }
}

function validate(v: AddressInput): FormError[] {
  const e: FormError[] = []
  if (!v.first_name.trim()) e.push({ fieldId: "ad-first", message: "Enter the name for this address." })
  if (!MOBILE.test(v.phone.replace(/[\s-]/g, "").replace(/^(\+91|91|0)/, ""))) e.push({ fieldId: "ad-phone", message: "Enter a 10-digit Indian mobile number." })
  if (v.address_1.trim().length < 5) e.push({ fieldId: "ad-line1", message: "Enter the house, street and area." })
  if (v.city.trim().length < 2) e.push({ fieldId: "ad-city", message: "Enter the city." })
  if (!PINCODE.test(v.postal_code.trim())) e.push({ fieldId: "ad-pin", message: "Enter a 6-digit PIN code." })
  if (!STATES.some(([c]) => c === v.province)) e.push({ fieldId: "ad-state", message: "Choose the state." })
  return e
}

const SERVER_FIELD: Record<string, string> = {
  first_name: "ad-first", phone: "ad-phone", address_1: "ad-line1", city: "ad-city", postal_code: "ad-pin", province: "ad-state", address_name: "ad-label",
}

export function AddressForm({ initial, id, onDone, onCancel }: { initial: AddressInput; id: string | null; onDone: () => void; onCancel?: () => void }) {
  const [v, setV] = useState(initial)
  const [errors, setErrors] = useState<FormError[]>([])
  const [pending, start] = useTransition()
  const set = (k: keyof AddressInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value }))
  const err = (fieldId: string) => errors.find((x) => x.fieldId === fieldId)?.message

  const submit = () =>
    start(async () => {
      const local = validate(v)
      setErrors(local)
      if (local.length) return
      const r = await saveAddress(id, v)
      if (!r.ok) return setErrors([{ fieldId: (r.field && SERVER_FIELD[r.field]) || "ad-first", message: r.message }])
      onDone()
    })

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="flex flex-col gap-4 border border-line bg-surface-0 p-5 sm:p-6"
      aria-labelledby="ad-form-h"
      data-testid="address-form"
    >
      <h2 id="ad-form-h" className="text-[18px] font-semibold leading-7">{id ? "Edit address" : "Add an address"}</h2>
      <FormErrorSummary errors={errors} />
      <Field id="ad-label" label="Label (optional)" placeholder="Home, Work, Parents…" maxLength={30} value={v.address_name} onChange={set("address_name")} error={err("ad-label")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="ad-first" label="First name" autoComplete="given-name" value={v.first_name} onChange={set("first_name")} error={err("ad-first")} />
        <Field id="ad-last" label="Last name (optional)" autoComplete="family-name" value={v.last_name} onChange={set("last_name")} />
      </div>
      <Field id="ad-phone" label="Mobile number" prefix="+91" inputMode="numeric" autoComplete="tel-national" value={v.phone} onChange={set("phone")} error={err("ad-phone")} hint="The courier calls this number." />
      <Field id="ad-line1" label="House, street and area" autoComplete="address-line1" value={v.address_1} onChange={set("address_1")} error={err("ad-line1")} />
      <Field id="ad-line2" label="Landmark (optional)" autoComplete="address-line2" value={v.address_2} onChange={set("address_2")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field id="ad-city" label="City" autoComplete="address-level2" value={v.city} onChange={set("city")} error={err("ad-city")} />
        <Field id="ad-pin" label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={v.postal_code} onChange={set("postal_code")} error={err("ad-pin")} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ad-state" className="text-label uppercase text-ink-muted">State</label>
        <select
          id="ad-state"
          autoComplete="address-level1"
          value={v.province}
          onChange={set("province")}
          aria-invalid={!!err("ad-state")}
          aria-describedby={err("ad-state") ? "ad-state-error" : undefined}
          className={clx("h-12 rounded-sm border bg-surface-0 px-3 text-body", err("ad-state") ? "border-error" : "border-line-strong")}
        >
          <option value="">Choose a state</option>
          {STATES.map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
        {err("ad-state") && <p id="ad-state-error" className="text-[13px] leading-5 text-error">{err("ad-state")}</p>}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] leading-5">
        <input type="checkbox" className="h-5 w-5 accent-ink" checked={v.is_default_shipping} onChange={(e) => setV((x) => ({ ...x, is_default_shipping: e.target.checked }))} />
        Use as my default address
      </label>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={pending} pendingLabel="Saving…">{id ? "Save address" : "Add address"}</Button>
        <Button type="button" variant="outline" onClick={onCancel ?? onDone} disabled={pending}>Cancel</Button>
      </div>
    </form>
  )
}

function AddressCard({ a, onEdit }: { a: SavedAddress; onEdit: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const name = [a.first_name, a.last_name].filter(Boolean).join(" ")

  return (
    <article className={clx("flex flex-col gap-3 border p-5", a.is_default_shipping ? "border-ink" : "border-line")} data-testid="address-card">
      <div className="flex items-center gap-3">
        <p className="text-[15px] font-semibold leading-6">{a.address_name || "Address"}</p>
        {a.is_default_shipping && (
          <span className="rounded-sm bg-ink px-2 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-[0.12em] text-surface-100">Default</span>
        )}
      </div>
      <p className="whitespace-pre-line text-[14px] leading-[22px] text-ink-muted">
        {`${name} · ${formatMobile(a.phone)}\n${a.address_1}${a.address_2 ? `, ${a.address_2}` : ""}\n${a.city}, ${stateName(a.province)} ${a.postal_code}`}
      </p>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Remove this address?">
          <span className="text-[14px] leading-5">Remove this address?</span>
          <Button variant="outline" pending={pending} pendingLabel="Removing…" onClick={() => start(async () => {
            const r = await removeAddress(a.id)
            if (!r.ok) setError(r.message)
          })}>Yes, remove</Button>
          <Button variant="link" onClick={() => setConfirming(false)}>Keep</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-5">
          <button type="button" onClick={onEdit} className="min-h-10 text-[13px] font-medium leading-5 underline">Edit</button>
          {!a.is_default_shipping && (
            <button type="button" disabled={pending} onClick={() => start(async () => {
              const r = await setDefaultAddress(a.id)
              if (!r.ok) setError(r.message)
            })} className="min-h-10 text-[13px] font-medium leading-5 underline">Set as default</button>
          )}
          <button type="button" onClick={() => setConfirming(true)} className="min-h-10 text-[13px] font-medium leading-5 underline">Remove</button>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] leading-5 text-error">{error}</p>}
    </article>
  )
}

export default function AddressesView({ addresses }: { addresses: SavedAddress[] }) {
  const [editing, setEditing] = useState<"new" | string | null>(null)
  const current = editing && editing !== "new" ? addresses.find((a) => a.id === editing) : undefined
  // Default first, then newest first as Medusa returns them.
  const sorted = [...addresses].sort((x, y) => Number(y.is_default_shipping) - Number(x.is_default_shipping))

  return (
    <div className="flex flex-col gap-6" data-testid="addresses-page-wrapper">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-[36px] font-semibold leading-[44px]">Addresses</h1>
        {!editing && addresses.length > 0 && (
          <Button variant="outline" onClick={() => setEditing("new")}>+ Add address</Button>
        )}
      </div>

      {editing && (
        <AddressForm
          key={editing}
          id={editing === "new" ? null : editing}
          initial={current ? toInput(current) : { ...blankAddress, is_default_shipping: addresses.length === 0 }}
          onDone={() => setEditing(null)}
        />
      )}

      {!editing && addresses.length === 0 && (
        <EmptyState label="Addresses" title="No saved addresses yet" primary={<Button onClick={() => setEditing("new")}>Add an address</Button>}>
          Save your home, work or a family member’s address to check out faster.
        </EmptyState>
      )}

      {addresses.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {sorted.map((a) => (
            <AddressCard key={a.id} a={a} onEdit={() => setEditing(a.id)} />
          ))}
        </div>
      )}
    </div>
  )
}
