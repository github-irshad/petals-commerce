import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

/*
 * Our mock of Shiprocket's API (EC-309). Shiprocket has a sandbox, but it
 * only takes requests from its own web page, so our app can't call it. This
 * answers the calls our provider makes and sends tracking messages like its
 * webhook when a parcel is moved along: from its page (npm run
 * mock:shiprocket) or a test. Nothing leaves this machine, nothing is booked
 * and nothing is charged.
 *
 * Reply shapes, 1 Jan 2027: pickup address, order and courier list are as the
 * sandbox really answered, and so are the refused bookings. A successful
 * booking, pickup, cancelling and tracking are from the documentation
 * (https://sandbox.shiprocket.in/apis/, https://apidocs.shiprocket.in),
 * because the sandbox never let one through.
 */
type Row = Record<string, any>
export type Scan = { status: number; reason?: string }
type Shipment = { shipment_id: number; order_id: number; reference: string; order: Row; cancelled: boolean; awb: string | null; courier: string | null; price: number; pickup: boolean; status: number; reason: string; scans: Row[]; clock: number }

/** The couriers and prices the sandbox listed for 0.5 kg from Kochi 682001 to Bengaluru 560001. [id, name, ₹, days, rating, road, from kg]. Most ratings, and the days of the 2 and 5 kg ones without a reply noted, are ours. */
const COURIERS = (
  [
    [1, "Blue Dart", 51, 3, 4.67, false, 0.5],
    [51, "Xpressbees Surface", 51, 4, 4.2, true, 0.5],
    [33, "Xpressbees", 58, 5, 4.1, true, 0.5],
    [54, "Ekart Logistics Surface", 65, 4, 4, true, 0.5],
    [60, "Ecom Express Air 500gms", 81.9, 2, 4.3, false, 0.5],
    [217, "India Post Speed Post Air", 105.3, 6, 3.9, false, 0.5],
    [39, "Delhivery Surface 5 Kgs", 223, 5, 4.4, true, 5],
    [24, "Xpressbees 2kg surface", 232, 2, 4.1, true, 2],
    [170, "Ekart 2Kg", 260.72, 4, 4, true, 2],
    [82, "DTDC 2kg", 264, 4, 4, true, 2],
    [228, "Ecom 500gm Air", 290, 2, 4.2, false, 0.5],
    [171, "Ekart 5Kg", 378.7, 4, 4, true, 5],
    [25, "Xpressbees 5kg", 580, 4, 4.1, true, 5],
  ] as const
).map(([id, name, rate, days, rating, road, from]) => ({ id, name, rate, days, rating, road, from }))
type Courier = (typeof COURIERS)[number]
/** Our guess for heavier parcels: the same price again for every slab. */
const chargedKg = (kg: number, l: number, b: number, h: number) => Math.max(kg, (l * b * h) / 5000)
const priceOf = (c: Courier, kg: number) => Math.round(c.rate * Math.max(1, Math.ceil(kg / c.from)) * 100) / 100
const LABELS: Record<number, string> = { 1: "AWB ASSIGNED", 13: "PICKUP ERROR", 20: "PICKUP EXCEPTION", 23: "PARTIAL DELIVERED", 73: "ON HOLD", 74: "RTO REQUESTED", 76: "UNTRACEABLE", 77: "ISSUE RELATED TO THE RECIPIENT", 3: "PICKUP GENERATED", 7: "DELIVERED", 8: "CANCELED", 9: "RTO INITIATED", 10: "RTO DELIVERED", 12: "LOST", 17: "OUT FOR DELIVERY", 18: "IN TRANSIT", 19: "OUT FOR PICKUP", 21: "UNDELIVERED", 25: "DAMAGED", 42: "PICKED UP", 46: "RTO IN TRANSIT" }

/** Whole journeys, step by step. */
export const JOURNEYS: Record<string, { title: string; scans: Scan[] }> = {
  delivered: { title: "Delivered", scans: [{ status: 42 }, { status: 18 }, { status: 17 }, { status: 7 }] },
  second_try: { title: "Nobody home, delivered on the second try", scans: [{ status: 42 }, { status: 18 }, { status: 17 }, { status: 21, reason: "Customer not available" }, { status: 17 }, { status: 7 }] },
  refused: { title: "Refused, back to the seller", scans: [{ status: 42 }, { status: 18 }, { status: 17 }, { status: 21, reason: "Customer Refused - OTP Verified" }, { status: 9 }, { status: 46 }, { status: 10 }] },
  lost: { title: "Lost on the way", scans: [{ status: 42 }, { status: 18 }, { status: 12 }] },
  skipped: { title: "Delivered, with no scans in between", scans: [{ status: 7 }] },
  pickup_missed: { title: "Pickup missed once, then delivered", scans: [{ status: 20 }, { status: 19 }, { status: 42 }, { status: 18 }, { status: 17 }, { status: 7 }] },
  on_hold: { title: "Held on the way, then delivered", scans: [{ status: 42 }, { status: 18 }, { status: 73 }, { status: 18 }, { status: 17 }, { status: 7 }] },
  courier_cancels: { title: "Courier cancels before pickup", scans: [{ status: 8 }] },
}

/** "2026-09-09 15:48:17", India time. */
const DAY = 86_400_000
const etd = (days: number) => new Date(Date.now() + days * DAY).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" })
const stamp = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")

export function shiprocketMock(opts: { webhookUrl: string; webhookToken: string; email: string; password: string; file?: string }) {
  const token = `mock-${Math.random().toString(36).slice(2)}`
  const shipments: Shipment[] = []
  const pickups = new Set<string>()
  const calls: string[] = []
  /** What should go wrong on the next booking. */
  const fault = { courierRefuses: false, walletLow: false, noCourier: false, pickupFails: false }
  let charged = 0
  let seq = 0
  // With a file, parcels are still here after a restart, like the orders in our database.
  if (opts.file && existsSync(opts.file)) {
    const saved = JSON.parse(readFileSync(opts.file, "utf8")) as Row
    shipments.push(...saved.shipments)
    for (const p of saved.pickups) pickups.add(p)
    charged = saved.charged
    seq = saved.seq
  }
  const save = () => opts.file && writeFileSync(opts.file, JSON.stringify({ shipments, pickups: [...pickups], charged, seq }))

  const byAwb = (awb: string) => shipments.find((s) => s.awb === awb)
  const scan = (s: Shipment, { status, reason }: Scan) => {
    // Every scan is at least a second after the one before, as on a real parcel.
    s.clock = Math.max(Date.now(), s.clock + 1000)
    s.status = status
    if (reason) s.reason = reason
    s.scans.push({ date: stamp(s.clock), status: `X-${status}`, activity: LABELS[status] ?? `Status ${status}`, location: "Mock hub", "sr-status": String(status), "sr-status-label": LABELS[status] ?? "NA" })
  }
  const message = (s: Shipment) => ({
    awb: s.awb,
    courier_name: s.courier,
    current_status: LABELS[s.status] ?? "",
    // An order status, from another list: here to catch code that reads it by mistake.
    current_status_id: 999,
    shipment_status: LABELS[s.status] ?? "",
    shipment_status_id: s.status,
    current_timestamp: stamp(s.clock).replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3 $2 $1"),
    order_id: s.reference,
    sr_order_id: s.order_id,
    undelivered_reason: s.reason,
    undelivered_reason_code: "",
    date: stamp(s.clock),
    is_return: 0,
    scans: s.scans,
  })
  const notify = async (s: Shipment) => (await fetch(opts.webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-api-key": opts.webhookToken }, body: JSON.stringify(message(s)), signal: AbortSignal.timeout(5000) })).status
  /** Moves a parcel one scan along and tells our webhook; the answer's status, 0 when nobody answers. */
  const move = async (awb: string, step: Scan, tell = true) => {
    const s = byAwb(awb)
    if (!s) throw new Error(`No parcel ${awb}`)
    scan(s, step)
    return tell ? notify(s).catch(() => 0) : 0
  }

  const api = (method: string, url: URL, body: Row): [number, Row] => {
    const path = url.pathname
    if (method === "GET" && path === "/courier/serviceability/") {
      const q = url.searchParams
      const kg = chargedKg(Number(q.get("weight")), Number(q.get("length")), Number(q.get("breadth")), Number(q.get("height")))
      const pin = /^[1-9]\d{5}$/
      if (!pin.test(q.get("pickup_postcode") ?? "") || !pin.test(q.get("delivery_postcode") ?? "") || !(kg > 0)) return [422, { message: "The given data was invalid.", status_code: 422 }]
      if (fault.noCourier) return [200, { message: "No courier service available for this route", status: 404 }]
      const list = COURIERS.map((c) => ({ courier_company_id: c.id, courier_name: c.name, rate: priceOf(c, kg), freight_charge: priceOf(c, kg), cod_charges: 0, cod: 1, estimated_delivery_days: String(c.days), etd: etd(c.days), etd_hours: c.days * 24, rating: c.rating, is_surface: c.road, min_weight: c.from, charge_weight: Math.max(c.from, kg), rto_charges: priceOf(c, kg) }))
      return [200, { currency: "INR", data: { available_courier_companies: list, recommended_courier_company_id: 1, shiprocket_recommended_courier_id: 1 }, status: 200 }]
    }
    if (method === "POST" && path === "/settings/company/addpickup") {
      if (pickups.has(body.pickup_location)) return [422, { message: "Address nick name already in use", status_code: 422 }]
      if (!/^\d{10}$/.test(String(body.phone)) || !/^\d{6}$/.test(String(body.pin_code)) || String(body.pickup_location).length > 36 || !/\d/.test(body.address) || String(body.address).length < 10) return [422, { message: "The given data was invalid.", status_code: 422 }]
      pickups.add(body.pickup_location)
      return [200, { success: true, address: { company_id: 1, pickup_code: body.pickup_location, address: body.address, address_2: body.address_2, city: body.city, state: body.state, country: body.country, pin_code: body.pin_code, email: body.email, phone: body.phone, name: body.name, id: ++seq, phone_verified: 0 }, pickup_id: seq }]
    }
    if (method === "POST" && path === "/orders/create/adhoc") {
      const missing = ["order_id", "order_date", "billing_customer_name", "billing_address", "billing_city", "billing_pincode", "billing_state", "billing_country", "billing_email", "billing_phone", "payment_method", "sub_total", "length", "breadth", "height", "weight"].filter((k) => !body[k])
      if (missing.length || String(body.order_id).length > 50 || !(body.order_items ?? []).length) return [422, { message: `The given data was invalid. ${missing.join(", ")}`, status_code: 422 }]
      if (!/^[6-9]\d{9}$/.test(String(body.billing_phone)) || body.billing_phone === "9999999999") return [422, { message: "Phone number is in invalid format", errors: { billing_phone: ["Phone number is in invalid format"] }, status_code: 422 }]
      if (!pickups.has(body.pickup_location)) return [422, { message: "Wrong Pickup location entered.", status_code: 422 }]
      let s = shipments.find((x) => x.reference === body.order_id)
      if (!s) {
        s = { shipment_id: 15_000_000 + ++seq, order_id: 16_000_000 + seq, reference: body.order_id, order: body, cancelled: false, awb: null, courier: null, price: 0, pickup: false, status: 0, reason: "", scans: [], clock: 0 }
        shipments.push(s)
      }
      return [200, { order_id: s.order_id, channel_order_id: s.reference, shipment_id: s.shipment_id, status: s.cancelled ? "CANCELED" : "NEW", status_code: 1, onboarding_completed_now: 0, awb_code: "", courier_company_id: "", courier_name: "", new_channel: false, packaging_box_error: "" }]
    }
    const m = path.match(/^\/shipments\/(\d+)$/)
    if (method === "GET" && m) {
      const s = shipments.find((x) => x.shipment_id === Number(m[1]))
      return [200, s ? { data: { id: s.shipment_id, order_id: s.order_id, awb: s.awb, courier: s.courier, status: s.status } } : {}]
    }
    if (method === "POST" && path === "/courier/assign/awb") {
      const s = shipments.find((x) => x.shipment_id === Number(body.shipment_id))
      if (!s) return [404, { message: "Shipment not found", status_code: 404 }]
      if (fault.walletLow) return [200, { awb_assign_status: 0, status_code: 350, message: "Please recharge your ShipRocket wallet." }]
      if (fault.courierRefuses) return [200, { awb_assign_status: 0, response: { data: "Error in generating awb with bluedart [BD-003]. Please try another courier." }, no_pickup_popup: 0, quick_pick: 0 }]
      if (s.awb) return [200, { awb_assign_status: 0, message: "AWB is already assigned" }]
      const courier = COURIERS.find((c) => c.id === Number(body.courier_id)) ?? COURIERS[0]
      const price = priceOf(courier, chargedKg(Number(s.order.weight), Number(s.order.length), Number(s.order.breadth), Number(s.order.height)))
      Object.assign(s, { awb: `MOCK${Date.now().toString().slice(-7)}${++seq}`, courier: courier.name, price })
      charged += price
      scan(s, { status: 1 })
      return [200, { awb_assign_status: 1, response: { data: { courier_company_id: courier.id, awb_code: s.awb, cod: s.order.payment_method === "COD" ? 1 : 0, order_id: s.order_id, shipment_id: s.shipment_id, awb_code_status: 1, assigned_date_time: { date: `${stamp(Date.now())}.000000`, timezone_type: 3, timezone: "Asia/Kolkata" }, applied_weight: s.order.weight, courier_name: s.courier, child_courier_name: null, pickup_scheduled_date: stamp(Date.now() + DAY), routing_code: "", rto_routing_code: "", invoice_no: s.reference, transporter_id: "", transporter_name: "" } } }]
    }
    if (method === "POST" && path === "/courier/generate/pickup") {
      const s = shipments.find((x) => x.shipment_id === Number(body.shipment_id?.[0]))
      if (!s?.awb || fault.pickupFails) return [400, { message: "Pickup could not be scheduled.", status_code: 400 }]
      if (s.pickup) return [400, { message: "Already in Pickup Queue." }]
      s.pickup = true
      scan(s, { status: 3 })
      return [200, { pickup_status: 1, response: { pickup_scheduled_date: stamp(Date.now() + DAY), pickup_token_number: `MOCK-${s.shipment_id}`, status: 3, data: `Pickup is confirmed by ${s.courier} For AWB :- ${s.awb}` } }]
    }
    if (method === "POST" && path === "/orders/cancel/shipment/awbs") {
      const s = byAwb(String(body.awbs?.[0]))
      if (!s || s.scans.some((x) => x["sr-status"] === "42")) return [400, { message: "AWB cannot be cancelled", status_code: 400 }]
      charged = Math.round((charged - s.price) * 100) / 100
      // The AWB is released; the order is New again.
      Object.assign(s, { awb: null, courier: null, price: 0, pickup: false, status: 0, scans: [] })
      return [200, { message: "Bulk Shipment cancellation is in progress. Please wait for some time." }]
    }
    return [404, { message: "404 Not Found", status_code: 404 }]
  }

  const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  const page = () => `<!doctype html><meta charset="utf-8"><title>Mock Shiprocket</title>
<style>body{font:15px system-ui;margin:2rem auto;max-width:60rem;padding:0 1rem}article{border:1px solid #ccc;border-radius:8px;padding:1rem;margin:1rem 0}button{margin:.2rem .3rem .2rem 0;padding:.35rem .7rem}li{color:#444}</style>
<h1>Mock Shiprocket</h1><p>Nothing here is real: no courier is booked and nothing is charged. Would have been charged: ₹${charged}.</p>
<form method="post" action="/_mock/fault">${Object.entries({ courierRefuses: "Courier refuses the booking", walletLow: "Wallet is too low", noCourier: "No courier serves the PIN code", pickupFails: "Pickup can't be scheduled" }).map(([k, l]) => `<button name="k" value="${k}">${(fault as Row)[k] ? "✔ " : ""}${l}</button>`).join("")}</form>
${shipments.filter((s) => s.awb).reverse().map((s) => `<article><b>${esc(s.awb)}</b> · ${esc(s.courier)} ₹${s.price} · to ${esc(s.order.billing_city)} ${esc(s.order.billing_pincode)} · ${esc(s.order.payment_method)} ₹${esc(s.order.sub_total)}
<ol>${s.scans.map((x) => `<li>${esc(x.date)} ${esc(x["sr-status-label"])}</li>`).join("")}</ol>
<form method="post" action="/_mock/move"><input type="hidden" name="awb" value="${esc(s.awb)}">
<p>One step: ${[20, 19, 42, 18, 17, 21, 7, 73, 76, 77, 74, 9, 46, 10, 23, 12, 25, 8].map((n) => `<button name="status" value="${n}">${LABELS[n]}</button>`).join("")}</p>
<p>Whole journey: ${Object.entries(JOURNEYS).map(([k, j]) => `<button name="journey" value="${k}">${esc(j.title)}</button>`).join("")}</p></form></article>`).join("") || "<p>No parcels yet. Pack an order in Seller Centre, then choose its courier there.</p>"}`

  const read = async (req: IncomingMessage) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    return Buffer.concat(chunks).toString()
  }
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost")
    const raw = await read(req)
    if (url.pathname === "/" || url.pathname.startsWith("/_mock/")) {
      if (req.method === "POST") {
        const f = new URLSearchParams(raw)
        if (url.pathname === "/_mock/fault") {
          const k = String(f.get("k")) as keyof typeof fault
          if (k in fault) fault[k] = !fault[k]
        } else {
          const awb = String(f.get("awb"))
          const status = Number(f.get("status"))
          const steps = JOURNEYS[String(f.get("journey"))]?.scans ?? [{ status, reason: status === 21 ? "Customer not available" : undefined }]
          for (const s of steps) await move(awb, s)
        }
        save()
        return void res.writeHead(303, { location: "/" }).end()
      }
      return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page())
    }
    const path = url.pathname.replace(/^\/v1\/external/, "")
    calls.push(`${req.method} ${path}`)
    const json = (status: number, body: Row) => void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body))
    const body = raw ? (JSON.parse(raw) as Row) : {}
    if (path === "/auth/login") return body.email === opts.email && body.password === opts.password ? json(200, { token }) : json(403, { message: "Invalid email and password combination", status_code: 403 })
    if (req.headers.authorization !== `Bearer ${token}`) return json(401, { message: "Token has expired", status_code: 401 })
    url.pathname = path
    const reply = api(req.method ?? "GET", url, body)
    if (req.method === "POST") save()
    return json(...reply)
  }
  const server = createServer((req, res) => void handle(req, res).catch((e) => res.writeHead(500).end(String(e?.message ?? e))))
  return {
    shipments,
    calls,
    fault,
    charged: () => charged,
    message: (awb: string) => message(byAwb(awb)!),
    move,
    /** Listens on this machine only. Port 0 takes any free one. */
    start: (port = 0) => new Promise<string>((ok, no) => server.once("error", no).listen(port, "127.0.0.1", () => ok(`http://localhost:${(server.address() as AddressInfo).port}/v1/external`))),
    stop: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections() }),
  }
}
