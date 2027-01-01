import { ALLOWED_MOVES, EVENT_STATUS, manualStepsFrom, nextStatus, PACKAGE_STATUSES, SHIPMENT_EVENTS } from "../status"
import { manualShippingProvider } from "../provider"
import { shippingProvider } from "../registry"
import { shipmentTimeline, shipmentTracking } from "../shopper-view"
import { packageState } from "../../shopper-orders"
import { trackedStatusOf } from "../package-shipment"

describe("package status moves (lifecycles §2, §3)", () => {
  it("maps every normalised event to a status", () => {
    for (const e of SHIPMENT_EVENTS) if (e !== "needs_attention") expect(PACKAGE_STATUSES).toContain(EVENT_STATUS[e])
    expect(EVENT_STATUS.delivery_attempted).toBe("delivery_failed")
    expect(EVENT_STATUS.cancelled_by_courier).toBe("ready_to_ship")
  })

  it("allows the diagram's moves", () => {
    expect(nextStatus("ready_to_ship", "picked_up")).toEqual({ ok: true, status: "shipped", moved: true })
    expect(nextStatus("shipped", "out_for_delivery")).toMatchObject({ ok: true, status: "out_for_delivery" })
    expect(nextStatus("out_for_delivery", "delivered")).toMatchObject({ ok: true, status: "delivered" })
    expect(nextStatus("out_for_delivery", "delivery_attempted")).toMatchObject({ ok: true, status: "delivery_failed" })
    expect(nextStatus("delivery_failed", "out_for_delivery")).toMatchObject({ ok: true, status: "out_for_delivery" })
    expect(nextStatus("delivery_failed", "rto_initiated")).toMatchObject({ ok: true, status: "rto" })
    expect(nextStatus("rto", "rto_delivered")).toMatchObject({ ok: true, status: "rto_delivered" })
    expect(nextStatus("shipped", "lost")).toMatchObject({ ok: true, status: "lost_or_damaged" })
    expect(nextStatus("shipped", "damaged")).toMatchObject({ ok: true, status: "lost_or_damaged" })
  })

  it("lets our team ship a package the seller never accepted or packed (#113, #115)", () => {
    expect(nextStatus("placed", "picked_up")).toMatchObject({ ok: true, status: "shipped" })
    expect(nextStatus("accepted", "picked_up")).toMatchObject({ ok: true, status: "shipped" })
    // But nothing else skips ahead.
    expect(nextStatus("placed", "delivered").ok).toBe(false)
    expect(nextStatus("placed", "out_for_delivery").ok).toBe(false)
  })

  it("rejects moves not in the diagram and never moves backwards", () => {
    for (const [from, event] of [
      ["shipped", "delivered"],
      ["delivered", "out_for_delivery"],
      ["delivered", "rto_initiated"],
      ["out_for_delivery", "picked_up"],
      ["rto", "delivered"],
      ["rto_delivered", "out_for_delivery"],
      ["lost_or_damaged", "delivered"],
      ["cancelled", "picked_up"],
      ["out_for_delivery", "lost"],
      ["shipped", "rto_initiated"],
    ] as const) {
      const r = nextStatus(from, event)
      expect(r.ok).toBe(false)
    }
    expect(nextStatus("delivered", "delivered")).toEqual({ ok: false, reason: "This package is already delivered." })
    expect(nextStatus("cancelled", "picked_up")).toEqual({ ok: false, reason: "A package that is cancelled can't become shipped." })
  })

  it("records an event that only confirms the status without moving", () => {
    expect(nextStatus("shipped", "in_transit")).toEqual({ ok: true, status: "shipped", moved: false })
    expect(nextStatus("rto", "rto_in_transit")).toEqual({ ok: true, status: "rto", moved: false })
    expect(nextStatus("out_for_delivery", "in_transit").ok).toBe(false)
  })

  it("offers only the allowed next steps by hand", () => {
    expect(manualStepsFrom("placed")).toEqual(["picked_up"])
    expect(manualStepsFrom("shipped")).toEqual(["out_for_delivery", "lost", "damaged"])
    expect(manualStepsFrom("out_for_delivery")).toEqual(["delivered", "delivery_attempted"])
    expect(manualStepsFrom("delivery_failed")).toEqual(["out_for_delivery", "rto_initiated"])
    expect(manualStepsFrom("delivered")).toEqual([])
    expect(manualStepsFrom("cancelled")).toEqual([])
    for (const s of PACKAGE_STATUSES) for (const step of manualStepsFrom(s)) expect(nextStatus(s, step).ok).toBe(true)
    expect(ALLOWED_MOVES.delivered).toEqual([])
  })

  it("works out the shipping status from Medusa before a shipment exists", () => {
    expect(trackedStatusOf({ status: "placed" }, null)).toBe("placed")
    expect(trackedStatusOf({ status: "packed" }, null)).toBe("ready_to_ship")
    expect(trackedStatusOf({ status: "cancelled" }, { package_status: "shipped" })).toBe("cancelled")
    expect(trackedStatusOf({ status: "out_for_delivery" }, { package_status: "out_for_delivery" })).toBe("out_for_delivery")
    expect(() => trackedStatusOf({ status: "return_requested" }, { package_status: "delivered" })).toThrow(/return/)
  })
})

describe("manual shipping provider", () => {
  it("takes the courier details our team typed, checked", async () => {
    await expect(manualShippingProvider.book({ order_id: "order_1", details: { courier_name: " Delhivery ", awb: "ab12345", tracking_url: "https://t.example.com/AB12345" } })).resolves.toEqual({
      courier_name: "Delhivery",
      awb: "AB12345",
      tracking_url: "https://t.example.com/AB12345",
    })
    await expect(manualShippingProvider.book({ order_id: "order_1", details: { courier_name: "X", awb: "AB12345", tracking_url: "http://t.example.com" } })).rejects.toThrow(/https/)
    await expect(manualShippingProvider.book({ order_id: "order_1", details: { courier_name: "X", awb: "AB 1;", tracking_url: "https://t.example.com" } })).rejects.toThrow(/AWB/)
    await expect(manualShippingProvider.book({ order_id: "order_1", details: { courier_name: "<b>X</b>", awb: "AB12345", tracking_url: "https://t.example.com" } })).rejects.toThrow(/plain text/)
    await expect(manualShippingProvider.book({ order_id: "order_1", details: { courier_name: "X", awb: "AB12345", tracking_url: "javascript:alert(1)" } })).rejects.toThrow()
  })
  it("maps its codes to normalised events, and is chosen by id", () => {
    expect(manualShippingProvider.normalise("delivered")).toEqual({ event: "delivered", raw_code: "delivered" })
    expect(manualShippingProvider.normalise("weird")).toBeNull()
    expect(shippingProvider("manual")).toBe(manualShippingProvider)
    expect(() => shippingProvider("acme")).toThrow(/Unknown/)
  })
})

describe("shopper view of a shipment", () => {
  const base = [
    { key: "placed", label: "Ordered", at: "2026-12-20T10:00:00.000Z", done: true },
    { key: "packed", label: "Packed by seller", at: null, done: true },
    { key: "shipped", label: "Shipped", at: "2026-12-21T10:00:00.000Z", done: true },
    { key: "delivered", label: "Delivered", at: null, done: false },
  ]
  it("reads the package status from the shipment, after cancel and returns", () => {
    expect(packageState({ status: "pending", package_shipment: { package_status: "out_for_delivery" } }).status).toBe("out_for_delivery")
    expect(packageState({ status: "pending", package_shipment: { package_status: "rto", shipped_at: "2026-12-21T10:00:00Z" } })).toMatchObject({ status: "rto", shipped_at: "2026-12-21T10:00:00.000Z" })
    expect(packageState({ status: "canceled", package_shipment: { package_status: "shipped" } }).status).toBe("cancelled")
    expect(packageState({ returns: [{ status: "requested" }], package_shipment: { package_status: "delivered" } }).status).toBe("return_requested")
    expect(packageState({ status: "pending", package_shipment: null }).status).toBe("placed")
  })
  it("shows courier, AWB and only an https link", () => {
    expect(shipmentTracking({ awb: "AB1", courier_name: "Delhivery", tracking_url: "https://t.example.com" })).toEqual({ number: "AB1", courier: "Delhivery", url: "https://t.example.com" })
    expect(shipmentTracking({ awb: "AB1", courier_name: "X", tracking_url: "javascript:alert(1)" })?.url).toBeNull()
    expect(shipmentTracking(null)).toBeNull()
  })
  it("adds out for delivery, failed attempts, RTO and lost to the timeline", () => {
    const out = shipmentTimeline("out_for_delivery", base, { package_status: "out_for_delivery", out_for_delivery_at: "2026-12-22T08:00:00Z", attempts: 0 })
    expect(out.map((s) => [s.key, s.done])).toEqual([["placed", true], ["packed", true], ["shipped", true], ["out_for_delivery", true], ["delivered", false]])
    const failed = shipmentTimeline("delivery_failed", base, { package_status: "delivery_failed", out_for_delivery_at: "2026-12-22T08:00:00Z", failed_at: "2026-12-22T12:00:00Z", attempts: 1, ndr_reason: "not_home" })
    expect(failed.map((s) => s.key)).toEqual(["placed", "packed", "shipped", "out_for_delivery", "delivery_failed", "delivered"])
    expect(failed[4].label).toBe("Delivery attempt failed · No one was at home")
    const again = shipmentTimeline("out_for_delivery", base, { package_status: "out_for_delivery", out_for_delivery_at: "2026-12-23T08:00:00Z", failed_at: "2026-12-22T12:00:00Z", attempts: 1, ndr_reason: "not_home" })
    expect(again.map((s) => s.key)).toEqual(["placed", "packed", "shipped", "delivery_failed", "out_for_delivery", "delivered"])
    const rto = shipmentTimeline("rto_delivered", base, { package_status: "rto_delivered", failed_at: "2026-12-22T12:00:00Z", attempts: 2, ndr_reason: "refused", rto_at: "2026-12-24T08:00:00Z", rto_delivered_at: "2026-12-26T08:00:00Z" })
    expect(rto.map((s) => [s.key, s.done])).toEqual([["placed", true], ["packed", true], ["shipped", true], ["delivery_failed", true], ["rto", true], ["rto_delivered", true]])
    expect(rto[3].label).toMatch(/2 tries/)
    const lost = shipmentTimeline("lost_or_damaged", base, { package_status: "lost_or_damaged", lost_at: "2026-12-22T12:00:00Z" })
    expect(lost.at(-1)).toMatchObject({ key: "lost_or_damaged", done: true })
    // No shipment, a return or a cancellation: the timeline is unchanged.
    expect(shipmentTimeline("shipped", base, null)).toBe(base)
    expect(shipmentTimeline("return_requested", base, { package_status: "delivered" })).toBe(base)
  })
})
