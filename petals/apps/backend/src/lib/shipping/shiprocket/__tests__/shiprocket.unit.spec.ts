import { shiprocketConfig } from "../client"
import { ndrReasonOf } from "../codes"
import { readUpdate, shiprocketProvider } from "../provider"
import { nextStatus } from "../../status"

const env = { SHIPROCKET_BASE_URL: "http://localhost:9050/v1/external", SHIPROCKET_EMAIL: "a", SHIPROCKET_PASSWORD: "b", SHIPROCKET_WEBHOOK_TOKEN: "c", SHIPROCKET_CONTACT_EMAIL: "d" } as unknown as NodeJS.ProcessEnv
const real = { ...env, SHIPROCKET_BASE_URL: "https://apiv2.shiprocket.in/v1/external" }

describe("Shiprocket provider (EC-309)", () => {
  it("never reaches a real account unless it is allowed, nor the stand-in in production", () => {
    expect(shiprocketConfig(env)).toBeTruthy()
    expect(shiprocketConfig({ ...env, SHIPROCKET_WEBHOOK_TOKEN: "" })).toBeNull()
    expect(shiprocketConfig({ ...env, NODE_ENV: "production" })).toBeNull()
    expect(shiprocketConfig(real)).toBeNull()
    expect(shiprocketConfig({ ...real, SHIPROCKET_ALLOW_REAL_BOOKINGS: "true" })).toBeTruthy()
    expect(shiprocketConfig({ ...real, SHIPROCKET_BASE_URL: "http://apiv2.shiprocket.in", SHIPROCKET_ALLOW_REAL_BOOKINGS: "true" })).toBeNull()
  })

  it("reads the shipment status, never the order status, with the reason on the last failed try", () => {
    // Shaped like the sample in Shiprocket's webhook guide: order status 15, shipment status 9.
    const update = readUpdate({
      awb: "SRBC1", current_status_id: 15, shipment_status_id: 9, date: "2026-09-09 15:48:17", undelivered_reason: "Customer Refused - OTP Verified",
      scans: [
        { date: "2026-09-09 15:48:17", "sr-status": 9 },
        { date: "2026-09-09 12:00:00", "sr-status": "21" },
        { date: "2026-09-08 12:00:00", "sr-status": "21" },
        { date: "2026-09-08 10:00:00", "sr-status": "NA" },
        { date: "", "sr-status": "17" },
      ],
    })
    expect(update).toEqual({ awb: "SRBC1", steps: [
      { raw_code: "21", occurred_at: "2026-09-08T06:30:00.000Z", ndr_reason: null },
      { raw_code: "21", occurred_at: "2026-09-09T06:30:00.000Z", ndr_reason: "refused" },
      { raw_code: "9", occurred_at: "2026-09-09T10:18:17.000Z", ndr_reason: null },
    ], unknown: [] })
    expect(readUpdate({ test: true })).toBeNull()
    // No `date`: the documentation's other time field. An unknown id is named, and a return never moves its order.
    expect(readUpdate({ awb: "A1", shipment_status_id: 42, current_timestamp: "23 05 2026 11:43:52" })!.steps).toEqual([{ raw_code: "42", occurred_at: "2026-05-23T06:13:52.000Z", ndr_reason: null }])
    expect(readUpdate({ awb: "A1", shipment_status_id: 71, date: "2026-09-09 15:48:17" })).toEqual({ awb: "A1", steps: [], unknown: ["71"] })
    expect(readUpdate({ awb: "A1", shipment_status_id: 1, date: "2026-09-09 15:48:17" })!.unknown).toEqual([])
    expect(readUpdate({ awb: "A1", shipment_status_id: 7, date: "2026-09-09 15:48:17", is_return: 1 })).toBeNull()
  })

  it("calls our team for a held, lost-sight-of or partly delivered parcel without moving it", () => {
    expect(shiprocketProvider.normalise("76")).toEqual({ event: "needs_attention", raw_code: "76", attention: "untraceable" })
    expect(shiprocketProvider.normalise("23")).toMatchObject({ attention: "partly_delivered" })
    expect(nextStatus("out_for_delivery", "needs_attention", true)).toEqual({ ok: true, status: "out_for_delivery", moved: false })
    expect(nextStatus("delivered", "needs_attention", true).ok).toBe(false)
    expect(shiprocketProvider.normalise("71")).toBeNull()
  })

  it("calls it a refusal only when the words say the customer refused", () => {
    expect(ndrReasonOf("Consignee refused to accept")).toBe("refused")
    expect(ndrReasonOf("Courier refused the area")).toBe("other")
    expect(ndrReasonOf("Customer not contactable")).toBe("unreachable")
    expect(ndrReasonOf("Incomplete address")).toBe("wrong_address")
    expect(ndrReasonOf("")).toBe("other")
  })

  it("lets a courier skip steps, but not a person, and never backwards", () => {
    expect(nextStatus("shipped", "delivered", true)).toMatchObject({ ok: true, status: "delivered" })
    expect(nextStatus("shipped", "delivered")).toMatchObject({ ok: false })
    expect(nextStatus("delivered", "out_for_delivery", true)).toMatchObject({ ok: false })
  })
})
