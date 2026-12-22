"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveBilling, type BillingInput } from "@lib/data/checkout"
import { GSTIN, PINCODE, STATES } from "@lib/seller/rules"
import { Button, useOnline } from "@modules/ui"
import { Field } from "@modules/ui/components/field"
import { FormErrorSummary, type FormError } from "@modules/ui/components/form-error-summary"
import { clx } from "@modules/ui/components/clx"

/*
 * Billing for the invoice (#175, design canvas "Checkout" › Payment):
 * "Billing address is the same as delivery address", or a form with the name
 * on the invoice, an optional GSTIN (for a business invoice with input tax
 * credit) and the billing address. The order is still delivered to the
 * delivery address. The server checks it all again.
 */

export type BillingNow = { same: boolean; name: string; gstin: string; address_1: string; city: string; postal_code: string; province: string }

const FIELD_ID: Record<string, string> = { gstin: "bl-gstin", postal_code: "bl-pin", province: "bl-state" }

function validate(v: BillingInput): FormError[] {
  const e: FormError[] = []
  if (v.name.trim().length < 2) e.push({ fieldId: "bl-name", message: "Enter the name for the invoice." })
  const g = v.gstin.replace(/\s/g, "").toUpperCase()
  if (g && !GSTIN.test(g)) e.push({ fieldId: "bl-gstin", message: "Enter a valid 15-character GSTIN, or leave it empty." })
  if (v.address_1.trim().length < 5) e.push({ fieldId: "bl-line1", message: "Enter the house, street and area." })
  if (v.city.trim().length < 2) e.push({ fieldId: "bl-city", message: "Enter the city." })
  if (!PINCODE.test(v.postal_code.trim())) e.push({ fieldId: "bl-pin", message: "Enter a 6-digit PIN code." })
  if (!STATES.some(([c]) => c === v.province)) e.push({ fieldId: "bl-state", message: "Choose the state." })
  return e
}

export function BillingSection({ initial }: { initial: BillingNow }) {
  const router = useRouter()
  const online = useOnline()
  const [v, setV] = useState<BillingInput>(initial)
  const [saved, setSaved] = useState(true)
  const [errors, setErrors] = useState<FormError[]>([])
  const [pending, start] = useTransition()
  const err = (id: string) => errors.find((x) => x.fieldId === id)?.message
  const set = (k: keyof BillingInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setSaved(false)
    setV((x) => ({ ...x, [k]: e.target.value }))
  }

  const save = (next: BillingInput) => {
    if (!online) return setErrors([{ fieldId: next.same ? "bl-same" : "bl-name", message: "You're offline. Check your connection and try again." }])
    const local = next.same ? [] : validate(next)
    setErrors(local)
    if (local.length) return
    start(async () => {
      const r = await saveBilling(next)
      if (!r.ok) return setErrors([{ fieldId: (r.field && FIELD_ID[r.field]) || (next.same ? "bl-same" : "bl-name"), message: r.message }])
      setSaved(true)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-col gap-3" data-testid="billing-section">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[14px] leading-5">
        <input
          id="bl-same"
          type="checkbox"
          checked={v.same}
          disabled={pending}
          onChange={(e) => {
            const next = { ...v, same: e.target.checked }
            setV(next)
            setErrors([])
            // Going back to "same" saves at once; a separate address waits for its form.
            if (next.same) save(next)
            else setSaved(false)
          }}
          className="h-[18px] w-[18px] accent-ink"
        />
        Billing address is the same as delivery address
      </label>
      {v.same && err("bl-same") && (
        <p role="alert" className="m-0 text-[13px] leading-5 text-error">
          {err("bl-same")}
        </p>
      )}

      {!v.same && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            save(v)
          }}
          className="flex flex-col gap-4 border border-line bg-surface-0 p-5"
          aria-labelledby="bl-h"
        >
          <div>
            <p id="bl-h" className="m-0 text-label uppercase">
              Billing address
            </p>
            <p className="m-0 mt-1 text-[13px] leading-5 text-ink-muted">This goes on your invoice. Your order is still delivered to the address above.</p>
          </div>
          <FormErrorSummary errors={errors} />
          <Field id="bl-name" label="Name on invoice" placeholder="Full name or business name" autoComplete="organization" maxLength={120} value={v.name} onChange={set("name")} error={err("bl-name")} />
          <Field
            id="bl-gstin"
            label="GSTIN (optional)"
            placeholder="15-character GSTIN"
            autoComplete="off"
            maxLength={15}
            value={v.gstin}
            onChange={set("gstin")}
            error={err("bl-gstin")}
            hint="Add this to get a GST invoice your business can claim input tax credit on."
          />
          <Field id="bl-line1" label="House, street and area" autoComplete="billing address-line1" value={v.address_1} onChange={set("address_1")} error={err("bl-line1")} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="bl-city" label="City" autoComplete="billing address-level2" value={v.city} onChange={set("city")} error={err("bl-city")} />
            <Field id="bl-pin" label="PIN code" inputMode="numeric" autoComplete="billing postal-code" maxLength={6} value={v.postal_code} onChange={set("postal_code")} error={err("bl-pin")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="bl-state" className="text-label uppercase text-ink-muted">
              State
            </label>
            <select
              id="bl-state"
              autoComplete="billing address-level1"
              value={v.province}
              onChange={set("province")}
              aria-invalid={!!err("bl-state")}
              aria-describedby={err("bl-state") ? "bl-state-error" : undefined}
              className={clx("h-12 rounded-sm border bg-surface-0 px-3 text-body", err("bl-state") ? "border-error" : "border-line-strong")}
            >
              <option value="">Choose a state</option>
              {STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            {err("bl-state") && (
              <p id="bl-state-error" className="text-[13px] leading-5 text-error">
                {err("bl-state")}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="outline" pending={pending} pendingLabel="Saving…" data-testid="save-billing">
              Use this billing address
            </Button>
            {saved && !pending && (
              <span className="text-[13px] leading-5 text-success" role="status">
                Saved for your invoice
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  )
}
