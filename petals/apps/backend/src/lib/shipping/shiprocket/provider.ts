import { createHash, timingSafeEqual } from "node:crypto"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { BookingError, type CourierOption, type Parcel, type ShippingProvider, type TrackingUpdate } from "../provider"
import { sameCourier } from "../same-courier"
import { isMock, shiprocket, shiprocketConfig } from "./client"
import { attentionOfStatus, eventOfStatus, isUnknownStatus, ndrReasonOf } from "./codes"

/*
 * Shiprocket behind our ShippingProvider (EC-309, ADR-003), from its
 * documentation of 1 Jan 2027: order → courier → AWB → pickup
 * (https://apidocs.shiprocket.in/guides/order-lifecycle/) and tracking by
 * webhook (https://apidocs.shiprocket.in/guides/webhooks/). Tried only
 * against our mock so far, never against a real account.
 */
type Row = Record<string, any>
/** A refused AWB says why in `response.data`, as words or under `awb_assign_error`; everything else in `message`. */
const refuse = (what: string, body?: Row, forSeller?: string) => {
  const words = [body?.message, body?.response?.data, body?.response?.data?.awb_assign_error].find((v): v is string => typeof v === "string" && !!v.trim())
  return new BookingError(`${what}${words ? ` Shiprocket said: ${words.replace(/[<>]/g, "").slice(0, 200)}` : ""}`, forSeller)
}
const hash = (v: unknown, n: number) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, n)
const mobile = (v: string) => v.replace(/\D/g, "").slice(-10)
const CANCELLED = 8

/** The seller's pickup address, registered once; its name comes from the address, so a changed address is a new one. */
async function pickupLocation(from: Parcel["from"], email: string) {
  const name = `pickup-${hash(from, 16)}`
  const res = await shiprocket("POST", "/settings/company/addpickup", {
    pickup_location: name,
    name: from.name,
    email,
    phone: mobile(from.phone),
    address: from.address_1,
    address_2: from.address_2 ?? "",
    city: from.city,
    state: from.state,
    country: "India",
    pin_code: from.pincode,
  })
  // A repeat is refused as already there. Any other refusal is kept, to explain why the order then fails.
  return { name, problem: res.body.success === true || /already/i.test(String(res.body.message ?? "")) ? null : res.body }
}

/** Our order at Shiprocket. The same parcel always gets the same reference, so a retry finds it instead of adding another. */
async function createOrder(parcel: Parcel, pickup: string, email: string) {
  const reference = `${parcel.order_id.replace(/[^A-Za-z0-9]/g, "-")}-${hash([pickup, parcel.to, parcel.box, parcel.value], 6)}`
  for (const again of ["", "-2", "-3", "-4", "-5"]) {
    const { body } = await shiprocket("POST", "/orders/create/adhoc", {
      order_id: `${reference}${again}`,
      order_date: parcel.ordered_on,
      pickup_location: pickup,
      billing_customer_name: parcel.to.name,
      billing_last_name: "",
      billing_address: parcel.to.address_1,
      billing_address_2: parcel.to.address_2 ?? "",
      billing_city: parcel.to.city,
      billing_pincode: parcel.to.pincode,
      billing_state: parcel.to.state,
      billing_country: "India",
      // Ours, not the shopper's: the courier needs their phone, not their email.
      billing_email: email,
      billing_phone: mobile(parcel.to.phone),
      shipping_is_billing: 1,
      order_items: parcel.items.map((i) => ({ name: i.title.slice(0, 100), sku: i.sku, units: i.quantity, selling_price: i.unit_price })),
      payment_method: parcel.cod ? "COD" : "Prepaid",
      sub_total: parcel.value,
      length: parcel.box.length_cm,
      breadth: parcel.box.width_cm,
      height: parcel.box.height_cm,
      weight: parcel.box.weight_g / 1000,
    })
    // A cancelled order comes back as it is and can't be used again: take the next reference.
    if (/^cancel/i.test(String(body.status ?? ""))) continue
    return { shipment_id: body.status_code === 1 && body.shipment_id ? Number(body.shipment_id) : null, body }
  }
  return { shipment_id: null, body: { message: "This parcel was cancelled there too many times." } as Row }
}

/** Couriers for the route that our PIN-code rules (#117) don't avoid, cheapest first. */
async function couriersFor(parcel: Parcel): Promise<{ all: number; options: CourierOption[] }> {
  const { box } = parcel
  // With its size: couriers charge for weight or volume, whichever is more.
  const q = new URLSearchParams({ pickup_postcode: parcel.from.pincode, delivery_postcode: parcel.to.pincode, weight: String(box.weight_g / 1000), length: String(box.length_cm), breadth: String(box.width_cm), height: String(box.height_cm), cod: parcel.cod ? "1" : "0" })
  const { status, body } = await shiprocket("GET", `/courier/serviceability/?${q}`)
  if (status >= 400 && status !== 404) throw refuse("The couriers couldn't be listed.", body)
  const number = (v: unknown) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null)
  // A route nobody serves comes back as 200 with no list.
  const all = ((body.data?.available_courier_companies ?? []) as Row[]).flatMap((c): CourierOption[] => {
    const price = number(c.rate)
    return price && c.courier_company_id && c.courier_name
      ? [{ id: String(c.courier_company_id), name: String(c.courier_name).replace(/[<>]/g, "").slice(0, 60), price, delivery_days: number(c.estimated_delivery_days), rating: number(c.rating), by: typeof c.is_surface === "boolean" ? (c.is_surface ? "road" : "air") : null }]
      : []
  })
  const options = all.filter((c) => !parcel.avoid_couriers.some((a) => sameCourier(c.name, a))).sort((x, y) => x.price - y.price || (x.delivery_days ?? 99) - (y.delivery_days ?? 99))
  return { all: all.length, options }
}

/** The courier asked for, or the cheapest. */
async function chooseCourier(parcel: Parcel, id?: string) {
  const { all, options } = await couriersFor(parcel)
  if (!options.length) {
    throw new BookingError(all ? `Every courier to ${parcel.to.pincode} is on the avoid list.` : `No courier goes from ${parcel.from.pincode} to ${parcel.to.pincode} for this parcel.`, "No courier takes this parcel to that PIN code right now. Our team will help.")
  }
  const chosen = id === undefined ? options[0] : options.find((c) => c.id === id)
  if (!chosen) throw new BookingError("That courier doesn't take this parcel.", "That courier doesn't take this parcel any more. Choose another.")
  return chosen
}

/** A live AWB already on the shipment (an earlier try got this far), or null. Asked before paying for one. */
async function existingAwb(shipmentId: number) {
  const { status, body } = await shiprocket("GET", `/shipments/${shipmentId}`)
  if (status !== 200) throw refuse("Couldn't check whether this parcel is already booked, so nothing was booked.", body)
  const d = (body.data ?? {}) as Row
  return d.awb && Number(d.status) !== CANCELLED ? { awb: String(d.awb), courier_name: String(d.courier ?? "Courier"), price: null } : null
}

async function assignAwb(parcel: Parcel, shipmentId: number, courierId?: string) {
  const courier = await chooseCourier(parcel, courierId)
  const { body } = await shiprocket("POST", "/courier/assign/awb", { shipment_id: shipmentId, courier_id: Number(courier.id), is_return: 0 })
  const data = (body.response?.data ?? {}) as Row
  if (body.awb_assign_status !== 1 || !data.awb_code) {
    throw refuse(body.status_code === 350 ? "The Shiprocket wallet is too low to book this courier. Recharge it, then book again." : "The courier couldn't be booked.", body)
  }
  return { awb: String(data.awb_code), courier_name: String(data.courier_name ?? courier.name), price: courier.price }
}

async function requestPickup(shipmentId: number) {
  const { body } = await shiprocket("POST", "/courier/generate/pickup", { shipment_id: [shipmentId] })
  if (body.pickup_status === 1 || /already in pickup queue/i.test(String(body.message ?? ""))) return
  throw refuse("The courier is booked but the pickup isn't. Book again to ask for the pickup; it isn't charged twice.", body, "The courier is booked, but its pickup isn't yet. Press the button again to ask for the pickup.")
}

const Scan = z.object({ date: z.string().max(40), "sr-status": z.union([z.string().max(10), z.number()]).nullish() })
const Update = z.object({
  awb: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1).max(60)),
  shipment_status_id: z.union([z.number(), z.string().max(10)]).nullish(),
  date: z.string().max(40).nullish(),
  current_timestamp: z.string().max(40).nullish(),
  is_return: z.union([z.boolean(), z.number(), z.string().max(5)]).nullish(),
  undelivered_reason: z.string().max(500).nullish(),
  scans: z.array(z.unknown()).max(1000).nullish(),
})

/** "2026-09-09 15:48:17", or "09 09 2026 15:48:17" in `current_timestamp`. The documentation doesn't name the time zone; taken as India's, where Shiprocket runs. */
function indiaTime(v: string | null | undefined) {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec((v ?? "").replace(/^(\d{2}) (\d{2}) (\d{4}) /, "$3-$2-$1 "))
  const d = m ? new Date(`${m[1]}T${m[2]}+05:30`) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

/**
 * Every step in a webhook, oldest first. Shiprocket doesn't repeat a message
 * we missed, but each one carries the parcel's whole scan history, so the
 * next message fills the gap. Null: nothing about a parcel (its test message),
 * or a shopper's return, which uses the same ids but must never move the order it came from.
 */
export function readUpdate(body: unknown): TrackingUpdate | null {
  const parsed = Update.safeParse(body)
  if (!parsed.success) return null
  const u = parsed.data
  if (["1", "true"].includes(String(u.is_return ?? "").toLowerCase())) return null
  const steps = (u.scans ?? []).flatMap((s) => {
    const scan = Scan.safeParse(s)
    const at = scan.success ? indiaTime(scan.data.date) : null
    return scan.success && at ? [{ raw_code: String(scan.data["sr-status"] ?? ""), occurred_at: at }] : []
  })
  const at = indiaTime(u.date) ?? indiaTime(u.current_timestamp)
  const last = String(u.shipment_status_id ?? "")
  if (at && last && !steps.some((s) => s.raw_code === last)) steps.push({ raw_code: last, occurred_at: at })
  const known = steps.filter((s) => eventOfStatus(s.raw_code)).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
  const attempt = known.map((s) => eventOfStatus(s.raw_code)).lastIndexOf("delivery_attempted")
  return { awb: u.awb, steps: known.map((s, i) => ({ ...s, ndr_reason: i === attempt ? ndrReasonOf(u.undelivered_reason ?? "") : null })), unknown: [...new Set(steps.map((s) => s.raw_code).filter(isUnknownStatus))] }
}

export const shiprocketProvider: ShippingProvider = {
  id: "shiprocket",
  async book({ parcel, courier_id }) {
    const c = shiprocketConfig()
    if (!c || !parcel) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Shiprocket isn't set up on this server.")
    const pickup = await pickupLocation(parcel.from, c.contactEmail)
    const order = await createOrder(parcel, pickup.name, c.contactEmail)
    if (!order.shipment_id && pickup.problem) throw refuse("Shiprocket didn't take the seller's pickup address. It needs 10 to 190 characters with a number in it, a 10-digit phone and a PIN code.", pickup.problem, "The courier didn't accept your pickup address. Check it in Settings: it needs at least 10 characters with a house or building number, and a 10-digit phone.")
    if (!order.shipment_id) throw refuse("Shiprocket didn't take this parcel.", order.body)
    const booked = (await existingAwb(order.shipment_id)) ?? (await assignAwb(parcel, order.shipment_id, courier_id))
    await requestPickup(order.shipment_id)
    return { ...booked, tracking_url: isMock(c) ? "" : `https://shiprocket.co/tracking/${encodeURIComponent(booked.awb)}` }
  },
  normalise(rawCode) {
    const event = eventOfStatus(rawCode)
    const attention = attentionOfStatus(rawCode)
    return event ? { event, raw_code: rawCode, ...(attention ? { attention } : {}) } : null
  },
  courier: {
    name: "Shiprocket",
    // Shiprocket refuses webhook addresses with its own name, "sr" or "kr" in them.
    webhook_key: "partner-1",
    ready: () => !!shiprocketConfig(),
    options: async (parcel) => (await couriersFor(parcel)).options,
    async cancel(awb) {
      const { status, body } = await shiprocket("POST", "/orders/cancel/shipment/awbs", { awbs: [awb] })
      if (status !== 200 && status !== 204) throw refuse("The courier couldn't be cancelled; it may already have the parcel.", body)
    },
    isGenuine(headers) {
      const given = Buffer.from(String(headers["x-api-key"] ?? ""))
      const ours = Buffer.from(shiprocketConfig()?.webhookToken ?? "")
      return ours.length > 0 && given.length === ours.length && timingSafeEqual(given, ours)
    },
    readUpdate,
  },
}
