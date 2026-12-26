"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useParams, useRouter } from "next/navigation"
import { deliverHere } from "@lib/data/checkout"
import { AddressForm, blankAddress, stateName } from "@modules/account/components/addresses-view"
import { Button, useOnline } from "@modules/ui"

/*
 * Checkout step 2, delivery address (#174, design canvas "Checkout"): the
 * shopper's saved addresses as a radio list, "+ Add a new address" (the
 * account's address form, checked again on the server), and "Deliver here",
 * which puts the address on the bag and checks that every seller can
 * deliver to its PIN code.
 */

export type CheckoutAddress = {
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
  created_at: string | null
}

const mobile = (p?: string | null) => (p && /^\+91\d{10}$/.test(p) ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p ?? "")

export function AddressStep({ addresses, selectedId }: { addresses: CheckoutAddress[]; selectedId: string | null }) {
  const router = useRouter()
  const online = useOnline()
  const { countryCode } = useParams<{ countryCode: string }>()
  const fallback = selectedId ?? addresses.find((a) => a.is_default_shipping)?.id ?? addresses[0]?.id ?? null
  const [picked, setPicked] = useState<string | null>(fallback)
  const [adding, setAdding] = useState(addresses.length === 0)
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const known = useRef(new Set(addresses.map((a) => a.id)))

  // A newly added address is picked straight away.
  useEffect(() => {
    const added = addresses.filter((a) => !known.current.has(a.id))
    if (added.length) setPicked(added.sort((a, b) => ((a.created_at ?? "") > (b.created_at ?? "") ? -1 : 1))[0].id)
    known.current = new Set(addresses.map((a) => a.id))
    if (addresses.length) setAdding(false)
  }, [addresses])

  const submit = () => {
    if (!picked) return setError("Choose an address, or add a new one.")
    if (!online) return setError("You're offline. Check your connection and try again.")
    setError(undefined)
    start(async () => {
      const r = await deliverHere(picked)
      if (!r.ok) return setError(r.message)
      // The page for the next step is always loaded fresh; refreshing as well would load it twice.
      router.push(`/${countryCode}/checkout?step=delivery`)
    })
  }

  return (
    <div className="flex flex-col gap-3 pt-5">
      {addresses.length > 0 && (
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="sr-only">Choose a delivery address</legend>
          {addresses.map((a) => {
            const on = picked === a.id
            const name = [a.first_name, a.last_name].filter(Boolean).join(" ")
            return (
              <label key={a.id} className={`flex cursor-pointer items-start gap-3 border bg-surface-0 p-4 text-[14px] leading-[22px] ${on ? "border-ink" : "border-line"}`} data-testid="checkout-address">
                <input type="radio" name="checkout-address" value={a.id} checked={on} onChange={() => setPicked(a.id)} className="mt-1 h-[18px] w-[18px] shrink-0 accent-ink" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">
                    {a.address_name || "Address"} · {name}
                  </span>
                  <span className="whitespace-pre-line text-ink-muted">
                    {`${a.address_1}${a.address_2 ? `, ${a.address_2}` : ""}\n${a.city}, ${stateName(a.province)} ${a.postal_code}${a.phone ? ` · ${mobile(a.phone)}` : ""}`}
                  </span>
                </span>
              </label>
            )
          })}
        </fieldset>
      )}

      {adding ? (
        <AddressForm
          id={null}
          initial={{ ...blankAddress, is_default_shipping: addresses.length === 0 }}
          onDone={() => router.refresh()}
          onCancel={addresses.length ? () => setAdding(false) : undefined}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="self-start border-b border-ink pb-0.5 text-button uppercase min-h-11" data-testid="add-address">
          + Add a new address
        </button>
      )}

      {error && (
        <p role="alert" className="m-0 text-[13px] leading-5 text-error" data-testid="address-error">
          {error}
        </p>
      )}
      {!adding && (
        <Button type="button" onClick={submit} pending={pending} pendingLabel="Checking delivery…" className="w-full self-start sm:w-auto" data-testid="deliver-here">
          Deliver here
        </Button>
      )}
    </div>
  )
}
