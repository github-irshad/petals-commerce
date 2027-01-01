"use client"

import { FormEvent, useCallback, useEffect, useState } from "react"
import { bookCourier, listCouriers, type CourierOption } from "@lib/seller/order-actions"
import { Button, Skeleton } from "@modules/ui"
import { FormFeedback, Note, useSellerForm } from "./form-bits"

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const keyOf = (c: CourierOption) => `${c.provider}:${c.id}`
const FIRST = 5

/** Under the name: how long, how, and how it's rated. Only what the courier tells us. */
const details = (c: CourierOption) =>
  [c.delivery_days && `About ${c.delivery_days} ${c.delivery_days === 1 ? "day" : "days"}`, c.by && `By ${c.by}`, c.rating && `Rated ${c.rating.toFixed(1)} of 5`].filter(Boolean).join(" · ")

/** The seller chooses the courier for their packed box, sees its price, and books it with its pickup (EC-309). */
export function ChooseCourier({ orderId, onBooked }: { orderId: string; onBooked: (name: string) => void }) {
  const [couriers, setCouriers] = useState<CourierOption[] | null>(null)
  const [chosen, setChosen] = useState("")
  const [all, setAll] = useState(false)
  const list = useSellerForm()
  const book = useSellerForm()

  const { run } = list
  const load = useCallback(() => {
    let found: CourierOption[] = []
    run(
      async () => {
        const r = await listCouriers(orderId)
        found = r.couriers ?? []
        return r
      },
      () => {
        setCouriers(found)
        setChosen(found[0] ? keyOf(found[0]) : "")
      }
    )
    // `run` is new on every render; the prices are asked for once per order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId])
  useEffect(load, [load])

  const pick = couriers?.find((c) => keyOf(c) === chosen)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pick) book.run(() => bookCourier(orderId, pick), () => onBooked(pick.name))
  }
  const fastest = couriers?.length ? Math.min(...couriers.map((c) => c.delivery_days ?? Infinity)) : Infinity

  return (
    <section aria-labelledby="courier-h" aria-busy={list.pending} className="flex flex-col gap-3 border border-line bg-surface-0 p-4 sm:p-6">
      <h2 id="courier-h" className="text-label uppercase">
        Choose a courier
      </h2>
      <FormFeedback errors={{}} message={list.message ?? book.message} />
      {!couriers ? (
        list.message ? (
          <Button variant="outline" className="self-start" onClick={load}>
            Try again
          </Button>
        ) : (
          <div role="status" className="flex flex-col gap-2">
            <span className="text-body-s text-ink-muted">Getting couriers and prices…</span>
            {[0, 1, 2].map((n) => (
              <Skeleton key={n} className="h-16 w-full" />
            ))}
          </div>
        )
      ) : couriers.length === 0 ? (
        <>
          <Note>No courier takes this box to that PIN code right now. Our team will arrange one; you can also check again later.</Note>
          <Button variant="outline" className="self-start" pending={list.pending} pendingLabel="Checking…" onClick={load}>
            Check again
          </Button>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          <fieldset disabled={book.pending} className="flex min-w-0 flex-col gap-3">
            <p className="text-body-s text-ink-muted">For your packed box, cheapest first. We pay the courier.</p>
            <div role="radiogroup" aria-labelledby="courier-h" className="flex flex-col gap-2">
              {(all ? couriers : couriers.slice(0, FIRST)).map((c, n) => {
                const tag = n === 0 ? "Cheapest" : c.delivery_days === fastest && couriers.findIndex((x) => x.delivery_days === fastest) === n ? "Fastest" : null
                return (
                  <label key={keyOf(c)} className={`flex cursor-pointer items-start gap-3 border p-3.5 text-[14px] leading-5 focus-within:outline focus-within:outline-2 focus-within:outline-ink ${chosen === keyOf(c) ? "border-ink" : "border-line"}`}>
                    <input type="radio" name="courier" value={keyOf(c)} checked={chosen === keyOf(c)} onChange={() => setChosen(keyOf(c))} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-ink" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="break-words font-semibold">{c.name}</span>
                      <span className="text-[13px] text-ink-muted">{[tag, details(c)].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{rupees(c.price)}</span>
                  </label>
                )
              })}
            </div>
            {!all && couriers.length > FIRST && (
              <button type="button" onClick={() => setAll(true)} className="min-h-11 self-start text-body-s underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                Show all {couriers.length} couriers
              </button>
            )}
            <Button type="submit" pending={book.pending} pendingLabel="Booking…" disabled={!pick} className="self-start">
              {pick ? `Book ${pick.name}` : "Book courier"}
            </Button>
            <p className="text-[12px] leading-[18px] text-ink-muted">This books the courier and asks for a pickup at your address. To change it after that, ask our team.</p>
          </fieldset>
        </form>
      )}
    </section>
  )
}
