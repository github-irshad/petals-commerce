import { addWorkingDays, arrivalWindow, isoDate, todayInIndia } from "../delivery/dates"
import { manualDeliveryProvider, packageWeight } from "../delivery/provider"
import { DEFAULT_SHIPPING_RULES as R, parseShippingRules, ShippingRules } from "../delivery/rules"
import { isServiceable, zoneFor } from "../delivery/zones"
import { quotePackages } from "../delivery"

describe("delivery zones (#87)", () => {
  it("reads the zone from the two PIN codes", () => {
    expect(zoneFor("682001", "682030")).toBe("local") // Kochi → Kochi
    expect(zoneFor("682001", "695001")).toBe("regional") // Kochi → Thiruvananthapuram
    expect(zoneFor("682001", "560001")).toBe("national") // Kochi → Bengaluru
    expect(zoneFor("682001", "781001")).toBe("special") // → Guwahati
    expect(zoneFor("682001", "744101")).toBe("special") // → Port Blair
    expect(zoneFor("682001", "682555")).toBe("special") // → Lakshadweep
    expect(zoneFor("190001", "560001")).toBe("special") // from Srinagar
    expect(zoneFor("781001", "781005")).toBe("local") // within Guwahati
  })

  it("refuses malformed, army post and blocked PIN codes", () => {
    const rules = { ...R, blocked_pincodes: ["110001"], blocked_prefixes: ["744"] }
    expect(isServiceable("68200", rules)).toBe(false)
    expect(isServiceable("012345", rules)).toBe(false)
    expect(isServiceable("900001", rules)).toBe(false)
    expect(isServiceable("110001", rules)).toBe(false)
    expect(isServiceable("744101", rules)).toBe(false)
    expect(isServiceable("110002", rules)).toBe(true)
  })
})

describe("delivery charges (#87, PRD §5 Delivery)", () => {
  it("charges the higher of actual and volumetric weight, per slab or part of one", async () => {
    // 2 × 300 g = 600 g → 2 slabs of 500 g
    expect(packageWeight([{ quantity: 2, weight: 300 }], R)).toBe(600)
    // 30 × 20 × 10 cm ÷ 5000 = 1.2 kg beats 400 g actual
    expect(packageWeight([{ quantity: 1, weight: 400, length: 30, width: 20, height: 10 }], R)).toBe(1200)
    // no weight → default 500 g
    expect(packageWeight([{ quantity: 1 }], R)).toBe(500)

    const p = manualDeliveryProvider(R)
    expect(await p.quote({ from_pincode: "682001", to_pincode: "560001", weight_g: 500 })).toMatchObject({ deliverable: true, zone: "national", amount: 70, chargeable_weight_g: 500 })
    expect(await p.quote({ from_pincode: "682001", to_pincode: "560001", weight_g: 1200 })).toMatchObject({ amount: 70 + 2 * 25, chargeable_weight_g: 1500 })
    expect(await p.quote({ from_pincode: "682001", to_pincode: "560001", weight_g: 20_001 })).toEqual({ deliverable: false, reason: "too_heavy" })
  })

  it("sums one charge per seller package; one undeliverable package makes the bag undeliverable", async () => {
    const now = new Date("2026-12-18T06:00:00Z") // Friday in India
    const res = await quotePackages(
      R,
      "560001",
      [
        { seller_id: "s1", origin_pincode: "560034", ships_in_days: 1, items: [{ quantity: 1, weight: 400 }] },
        { seller_id: "s2", origin_pincode: null, ships_in_days: 3, items: [{ quantity: 3, weight: 300 }] },
      ],
      now
    )
    expect(res.deliverable).toBe(true)
    expect(res.packages[0]).toMatchObject({ zone: "local", amount: 40 })
    // s2 ships from the fallback (Kochi): national, 900 g → 2 slabs
    expect(res.packages[1]).toMatchObject({ zone: "national", amount: 95 })
    expect(res.total).toBe(135)

    const blocked = await quotePackages({ ...R, blocked_prefixes: ["56"] }, "560001", [{ seller_id: "s1", origin_pincode: "560034", ships_in_days: 1, items: [{ quantity: 1 }] }], now)
    expect(blocked).toMatchObject({ deliverable: false, total: 0, packages: [{ deliverable: false, reason: "not_serviced" }] })
  })
})

describe("arrival dates", () => {
  it("counts working days Monday to Saturday in India time", () => {
    // 19:00 UTC Saturday is already Sunday in India
    expect(isoDate(todayInIndia(new Date("2026-12-19T19:00:00Z")))).toBe("2026-12-20")
    // Saturday + 1 working day skips Sunday
    expect(isoDate(addWorkingDays(new Date("2026-12-19T00:00:00Z"), 1))).toBe("2026-12-21")
    // Friday 18 Dec: ships in 3 → Tue 22; +3..6 → Fri 25 .. Tue 29
    expect(arrivalWindow(3, 3, 6, new Date("2026-12-18T06:00:00Z"))).toEqual({ arrives_from: "2026-12-25", arrives_to: "2026-12-29" })
  })
})

describe("delivery rules", () => {
  it("accepts the defaults and refuses bad rules", () => {
    expect(ShippingRules.safeParse(R).success).toBe(true)
    expect(ShippingRules.safeParse({ ...R, zones: { ...R.zones, local: { ...R.zones.local, transit_days_min: 5, transit_days_max: 2 } } }).success).toBe(false)
    expect(ShippingRules.safeParse({ ...R, extra: 1 }).success).toBe(false)
    expect(ShippingRules.safeParse({ ...R, blocked_prefixes: ["9"] }).success).toBe(false)
    expect(parseShippingRules(null).usedDefaults).toBe(true)
    expect(parseShippingRules({ nonsense: true }).usedDefaults).toBe(true)
    expect(parseShippingRules({ ...R, slab_g: 250 })).toMatchObject({ usedDefaults: false, rules: { slab_g: 250 } })
  })
})
