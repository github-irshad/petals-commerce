import { codPackageFinished } from "../open-cod"

const today = "2026-12-27"
const pkg = (p: Partial<Parameters<typeof codPackageFinished>[0]>) => codPackageFinished({ status: "placed", ndr_reason: null, return_until: null, returns: [], ...p }, today)

describe("one cash on delivery order at a time", () => {
  it("keeps an order open until it is delivered and its return period is over", () => {
    for (const status of ["placed", "accepted", "packed", "shipped", "out_for_delivery", "delivery_failed", "rto"] as const) expect(pkg({ status })).toBe(false)
    expect(pkg({ status: "delivered", return_until: "2026-12-27" })).toBe(false)
    expect(pkg({ status: "delivered", return_until: "2026-12-26" })).toBe(true)
    expect(pkg({ status: "delivered", return_until: null })).toBe(true)
  })

  it("waits for a return under way, even after the window, and ends with its refund", () => {
    expect(pkg({ status: "return_requested", return_until: "2026-12-20", returns: ["approved"] })).toBe(false)
    expect(pkg({ status: "returned", return_until: "2026-12-30", returns: ["refunded"] })).toBe(true)
    expect(pkg({ status: "delivered", return_until: "2026-12-20", returns: ["cancelled"] })).toBe(true)
  })

  it("frees the shopper when it was cancelled or the courier failed, not when they refused it", () => {
    expect(pkg({ status: "cancelled" })).toBe(true)
    expect(pkg({ status: "lost_or_damaged" })).toBe(true)
    expect(pkg({ status: "rto_delivered", ndr_reason: "courier_refused" })).toBe(true)
    expect(pkg({ status: "rto_delivered", ndr_reason: "refused" })).toBe(false)
    expect(pkg({ status: "rto_delivered", ndr_reason: "not_home" })).toBe(false)
  })
})
