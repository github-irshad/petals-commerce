import { addDays, packageState, tabsOf } from "../shopper-orders"

describe("package status from Medusa's fields (#181, lifecycles §2)", () => {
  it("follows the fulfilment: placed → packed → shipped → delivered", () => {
    expect(packageState({ status: "pending" }).status).toBe("placed")
    expect(packageState({ fulfillments: [{ packed_at: "2026-12-20T10:00:00Z" }] }).status).toBe("packed")
    expect(packageState({ fulfillments: [{ packed_at: "2026-12-20T10:00:00Z", shipped_at: "2026-12-21T10:00:00Z" }] }).status).toBe("shipped")
    // Accepted by the seller (#113) until it is packed
    const package_acceptance = { accepted_at: "2026-12-20T09:00:00Z" }
    expect(packageState({ status: "pending", package_acceptance }).status).toBe("accepted")
    expect(packageState({ package_acceptance, fulfillments: [{ packed_at: "2026-12-20T10:00:00Z" }] }).status).toBe("packed")
    expect(packageState({ status: "canceled", package_acceptance }).status).toBe("cancelled")
    const d = packageState({ fulfillments: [{ packed_at: "2026-12-20T10:00:00Z", shipped_at: "2026-12-21T10:00:00Z", delivered_at: "2026-12-23T10:00:00Z" }] })
    expect(d).toMatchObject({ status: "delivered", delivered_at: "2026-12-23T10:00:00.000Z" })
  })

  it("ignores cancelled fulfilments, and cancelled or returned orders win", () => {
    expect(packageState({ fulfillments: [{ shipped_at: "2026-12-21T10:00:00Z", canceled_at: "2026-12-21T11:00:00Z" }] }).status).toBe("placed")
    expect(packageState({ status: "canceled", fulfillments: [{ packed_at: "2026-12-20T10:00:00Z" }] }).status).toBe("cancelled")
    expect(packageState({ fulfillments: [{ delivered_at: "2026-12-23T10:00:00Z" }], returns: [{ status: "requested" }] }).status).toBe("return_requested")
    expect(packageState({ fulfillments: [{ delivered_at: "2026-12-23T10:00:00Z" }], returns: [{ status: "received" }] }).status).toBe("returned")
    expect(packageState({ fulfillments: [{ delivered_at: "2026-12-23T10:00:00Z" }], returns: [{ status: "canceled" }] }).status).toBe("delivered")
  })

  it("puts an order under the tabs its packages need", () => {
    expect(tabsOf(["placed", "delivered"])).toEqual(["all", "in_progress"])
    expect(tabsOf(["delivered", "cancelled"])).toEqual(["all", "delivered"])
    expect(tabsOf(["cancelled"])).toEqual(["all"])
    expect(tabsOf(["delivered", "return_requested"])).toEqual(["all", "returns"])
  })

  it("counts the return window in India's calendar days", () => {
    // Delivered 23 Dec, 20:00 IST → 3 days → 26 Dec.
    expect(addDays("2026-12-23T14:30:00Z", 3)).toBe("2026-12-26")
    // Delivered 23 Dec, 23:30 IST (18:00 UTC) is still 23 Dec in India.
    expect(addDays("2026-12-23T18:00:00Z", 3)).toBe("2026-12-26")
  })
})
