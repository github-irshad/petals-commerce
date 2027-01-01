"use client"

import Image from "next/image"
import { useRouter } from "next/navigation"
import { FormEvent, ReactNode, useState } from "react"
import { packOrder, shipOrder } from "@lib/seller/order-actions"
import type { SellerEarnings, SellerPack, ShipMethod } from "@lib/seller/pack"
import { PACKAGE_FIELDS, PACKAGE_LABEL, readPackage, type PackageField, type PackageText } from "@lib/seller/package-size"
import { Button, Field } from "@modules/ui"
import { buttonClasses } from "@modules/ui/components/button"
import { ChooseCourier } from "./choose-courier"
import { FormFeedback, Note, useSellerForm } from "./form-bits"

/** With paise, so the lines add up to the total. */
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const kg = (g: number) => `${(g / 1000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} kg`

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border border-line bg-surface-0 p-4 sm:p-6">
      <h2 className="text-label uppercase">{title}</h2>
      {children}
    </section>
  )
}

/** "Charged as 1.4 kg", with the reason when size counts more than weight. */
function Charged({ box, divisor }: { box: PackageText; divisor: number }) {
  const { values: v, errors } = readPackage(box, true)
  if (Object.keys(errors).length || !v.weight || !v.length || !v.width || !v.height) {
    return <p className="text-body-s text-ink-muted">Measure the closed box. Couriers charge for its weight or its size, whichever counts for more.</p>
  }
  const volumetric = Math.ceil((v.length * v.width * v.height * 1000) / divisor)
  const big = volumetric > v.weight
  return (
    <p className="text-body-s" aria-live="polite">
      <strong className="font-semibold">Charged as {kg(Math.max(volumetric, v.weight))}.</strong>{" "}
      <span className="text-ink-muted">
        {big
          ? `The box is light but large, so its size counts: ${v.length} × ${v.width} × ${v.height} cm ÷ ${divisor} = ${kg(volumetric)}, more than the ${kg(v.weight)} it weighs.`
          : `Its weight counts: by size it would be ${kg(volumetric)}.`}
      </span>
    </p>
  )
}

/** Every line between the sale price and what the seller gets (#120): label, note, amount. */
function earningRows(e: SellerEarnings, method: ShipMethod): [string, string, string][] {
  const minus = (n: number) => (n > 0 ? `−${rupees(n)}` : rupees(0))
  return [
    ["Sale price", e.platform_discount > 0 ? `Including GST. The shopper used a coupon; we pay the ${rupees(e.platform_discount)} for it.` : "Including GST", rupees(e.sale_price)],
    ...(method === "self_ship" && e.delivery_charge > 0 ? [["Delivery charge", "Paid by the shopper; yours because you ship it", `+${rupees(e.delivery_charge)}`] as [string, string, string]] : []),
    ...(e.commission_percent === null
      ? e.items.map((i, n): [string, string, string] => ["Commission", `${n + 1}. ${i.title}: ${i.percent}% of ${rupees(i.total)}`, minus(i.commission)])
      : [["Commission", `${e.commission_percent}% of the sale price`, minus(e.commission)] as [string, string, string]]),
    ["Fixed fee", "Per order", minus(e.fixed_fee)],
    ["GST on our fees", `${e.fee_gst_percent}%`, minus(e.fee_gst)],
    ...(e.tcs_percent > 0 ? [["TCS", `${e.tcs_percent}% of ${rupees(e.taxable_value)}, the value before GST on your invoice. You claim it back in your GST return.`, minus(e.tcs)] as [string, string, string]] : []),
  ]
}

/** Pack and ship (#115, design canvas "Seller-ship"): box, who ships it, label with invoice, then tracking. */
export function PackAndShip({ data }: { data: SellerPack }) {
  const { order: o, packing, earnings } = data
  const router = useRouter()
  const { errors, setErrors, message, pending, run } = useSellerForm()
  const start = packing ?? data.suggested
  const [box, setBox] = useState<PackageText>(() => Object.fromEntries(PACKAGE_FIELDS.map((k) => [k, start[k] ? String(start[k]) : ""])) as PackageText)
  const [method, setMethod] = useState<ShipMethod>(packing?.method ?? "platform")
  const [track, setTrack] = useState({ courier_name: "", awb: "", tracking_url: "" })
  const [editing, setEditing] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const packed = o.status === "packed"
  const form = data.can_pack && (!packed || editing || !packing)
  const shipsWith: ShipMethod = form ? method : (packing?.method ?? "platform")

  const pack = (e: FormEvent) => {
    e.preventDefault()
    setDone(null)
    run(
      () => packOrder(o.order_id, box, method),
      () => {
        setEditing(false)
        setDone(packed ? "Changes saved. If you printed the label already, print it again." : method === "platform" ? "Packed. Your next step is below." : "Packed. Print the label and invoice next.")
        router.refresh()
      }
    )
  }
  const ship = (e: FormEvent) => {
    e.preventDefault()
    setDone(null)
    run(
      () => shipOrder(o.order_id, track),
      () => {
        setDone("Marked shipped. The shopper can now track it.")
        router.refresh()
      }
    )
  }
  const change = () => {
    setErrors({})
    setDone(null)
    setEditing(!editing)
  }

  const modes: { id: ShipMethod; title: string; text: string }[] = [
    { id: "platform", title: "Ship with Selected by Mike", text: "We pay the courier and the tracking updates by itself. Keep the box ready for pickup." },
    { id: "self_ship", title: "Self-ship", text: data.can_self_ship ? "You book and pay your own courier, then add the tracking number here." : "Not for cash on delivery orders: our courier collects the cash." },
  ]

  return (
    <div className="flex flex-col gap-5">
      <p role="status" className={done ? "border border-ink bg-surface-0 px-4 py-3 text-body-s" : "sr-only"}>
        {done}
      </p>
      {data.cancel_requested && <Note tone="alert">The shopper asked to cancel this order. Don&apos;t hand it over until our team decides.</Note>}
      {o.cancellation && <Note tone="alert">This order was cancelled. Don&apos;t ship it.</Note>}
      {o.status === "placed" && <Note>Accept this order in your queue first, then pack it.</Note>}
      <FormFeedback errors={errors} message={message} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card title="1 · What's in the box">
            <ul>
              {o.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 border-b border-line py-3 first:pt-0">
                  <span className="relative aspect-[4/5] w-11 shrink-0 overflow-hidden bg-surface-200">{i.thumbnail && <Image src={i.thumbnail} alt="" fill sizes="44px" className="object-cover" />}</span>
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block text-[14px] font-medium leading-5">{i.title}</span>
                    <span className="block text-[12px] leading-[18px] text-ink-muted">{[i.variant, i.sku && `SKU ${i.sku}`].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="text-[14px] tabular-nums">× {i.quantity}</span>
                </li>
              ))}
            </ul>
            <p className="text-[12px] leading-[18px] text-ink-muted">Pack exactly these items. Put the invoice inside and the label outside.</p>
          </Card>

          {form ? (
            <form onSubmit={pack} noValidate>
              <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">
                <Card title="2 · Packed size and weight">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {PACKAGE_FIELDS.map((k: PackageField) => (
                      <Field key={k} id={k} label={PACKAGE_LABEL[k]} inputMode="numeric" maxLength={6} value={box[k]} onChange={(e) => setBox({ ...box, [k]: e.target.value })} error={errors[k]} />
                    ))}
                  </div>
                  <Charged box={box} divisor={data.volumetric_divisor} />
                </Card>
                <Card title="3 · How it ships">
                  <div role="radiogroup" aria-label="Shipping method" className="flex flex-col gap-2">
                    {modes.map((m) => {
                      const off = m.id === "self_ship" && !data.can_self_ship
                      return (
                        <label key={m.id} className={`flex items-start gap-3 border p-3.5 text-[14px] leading-5 focus-within:outline focus-within:outline-2 focus-within:outline-ink ${method === m.id ? "border-ink" : "border-line"} ${off ? "cursor-not-allowed text-ink-muted" : "cursor-pointer"}`}>
                          <input type="radio" name="method" value={m.id} checked={method === m.id} disabled={off} onChange={() => setMethod(m.id)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-ink" />
                          <span className="flex flex-col gap-0.5">
                            <span className="font-semibold">{m.title}</span>
                            <span className="text-[13px] text-ink-muted">{m.text}</span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <Button type="submit" pending={pending} pendingLabel="Saving…">
                      {packed ? "Save changes" : "Mark as packed"}
                    </Button>
                    {editing && (
                      <Button variant="outline" onClick={change}>
                        Keep as it was
                      </Button>
                    )}
                  </div>
                </Card>
              </fieldset>
            </form>
          ) : (
            packing && (
              <Card title="2 · Packed box">
                <p className="text-body-s">
                  {packing.length} × {packing.width} × {packing.height} cm, {kg(packing.weight)} · charged as {kg(packing.chargeable_weight)}
                  <span className="block text-ink-muted">{modes.find((m) => m.id === packing.method)?.title}</span>
                </p>
                {packed && data.can_pack && (
                  <button type="button" onClick={change} className="min-h-11 self-start text-body-s underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                    Change the box or how it ships
                  </button>
                )}
              </Card>
            )
          )}

          {data.can_choose_courier && !editing && (
            <ChooseCourier
              // A corrected box has other prices.
              key={packing ? [packing.weight, packing.length, packing.width, packing.height].join() : ""}
              orderId={o.order_id}
              onBooked={(name) => {
                setDone(`${name} is booked. Print the label now, with the tracking number on it, and keep the box ready.`)
                router.refresh()
              }}
            />
          )}

          {data.ship_to && !editing && (
            <Card title="Label and invoice">
              <address className="break-words text-body-s not-italic">
                <span className="font-semibold">{data.ship_to.name}</span>
                {[data.ship_to.company, data.ship_to.address_1, data.ship_to.address_2, [data.ship_to.city, data.ship_to.state, data.ship_to.postal_code].filter(Boolean).join(" "), data.ship_to.phone && `Phone ${data.ship_to.phone}`].filter(Boolean).map((l, i) => (
                  <span key={i} className="block">
                    {l}
                  </span>
                ))}
              </address>
              {data.address_prints === false && <Note tone="alert">Some letters in this address can&apos;t be printed on the label. Write the address by hand from above.</Note>}
              {!data.has_gstin && <Note>There&apos;s no GSTIN on your account, so only the label prints. Put your own bill in the box.</Note>}
              <a href={`/api/seller/orders/${o.order_id}/documents`} target="_blank" rel="noopener" className={buttonClasses("outline", { className: "self-start" })}>
                {data.has_gstin ? "Print label and invoice" : "Print label"}
              </a>
              <p className="text-[12px] leading-[18px] text-ink-muted">Use the address only to deliver this order.</p>
            </Card>
          )}

          {packed && !editing && packing?.method === "platform" && !data.can_choose_courier && !data.shipment && <Note>Waiting for a courier. Our team books it and adds the tracking number.</Note>}
          {packed && data.shipment?.pickup_failed && <Note tone="alert">The courier didn&apos;t pick up the box. Keep it ready: they try again, and our team is checking.</Note>}
          {packed && !editing && data.can_ship && (
            <form onSubmit={ship} noValidate>
              <fieldset disabled={pending} className="min-w-0">
                <Card title="Tracking">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="courier_name" label="Courier" maxLength={60} value={track.courier_name} onChange={(e) => setTrack({ ...track, courier_name: e.target.value })} error={errors.courier_name} />
                    <Field id="awb" label="Tracking number" maxLength={44} autoComplete="off" value={track.awb} onChange={(e) => setTrack({ ...track, awb: e.target.value })} error={errors.awb} hint="From the courier's receipt" />
                    <Field id="tracking_url" label="Tracking link (optional)" type="url" maxLength={500} placeholder="https://" value={track.tracking_url} onChange={(e) => setTrack({ ...track, tracking_url: e.target.value })} error={errors.tracking_url} className="sm:col-span-2" />
                  </div>
                  <p className="text-[12px] leading-[18px] text-ink-muted">Add this once the courier has the box. Shoppers need the number, and we need it to settle a lost or late parcel. It can&apos;t be changed later.</p>
                  <Button type="submit" pending={pending} pendingLabel="Saving…" className="self-start">
                    Mark shipped
                  </Button>
                </Card>
              </fieldset>
            </form>
          )}
          {data.shipment && (
            <Card title="Tracking">
              <p className="break-words text-body-s">
                {data.shipment.courier_name} · {data.shipment.awb}
                <span className="block text-ink-muted">{packed ? "Booked. Waiting for the courier to pick it up." : o.label}</span>
              </p>
              {data.shipment.tracking_url && (
                <a href={data.shipment.tracking_url} target="_blank" rel="noopener noreferrer" className="min-h-11 content-center self-start text-body-s underline underline-offset-2">
                  Track the parcel
                </a>
              )}
            </Card>
          )}
        </div>

        {earnings && (
          <aside aria-labelledby="earn-h" className="flex flex-col gap-3 border border-ink bg-surface-0 p-4 sm:p-6">
            <h2 id="earn-h" className="text-label uppercase">
              What you get from this order
            </h2>
            <dl>
              {earningRows(earnings, shipsWith).map(([label, note, value]) => (
                <div key={label + note} className="flex justify-between gap-3 border-t border-line py-2.5">
                  <dt className="min-w-0 break-words text-[14px] leading-5">
                    {label}
                    <span className="block text-[12px] leading-[18px] text-ink-muted">{note}</span>
                  </dt>
                  <dd className="whitespace-nowrap text-[14px] leading-6 tabular-nums">{value}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t border-ink py-2.5 font-semibold">
                <dt className="text-[14px] leading-6">You get</dt>
                <dd className="whitespace-nowrap text-[18px] leading-6 tabular-nums">{rupees(earnings.net[shipsWith] ?? earnings.net.platform)}</dd>
              </div>
            </dl>
            <p className="text-[12px] leading-[18px] text-ink-muted">
              {shipsWith === "self_ship"
                ? "You pay your own courier from this. "
                : earnings.delivery_charge > 0
                  ? `The ${rupees(earnings.delivery_charge)} delivery charge the shopper paid covers our courier. `
                  : ""}
              If the order is delivered and kept. Income-tax TDS, where it applies, is also taken from your payout.
            </p>
          </aside>
        )}
      </div>
    </div>
  )
}
