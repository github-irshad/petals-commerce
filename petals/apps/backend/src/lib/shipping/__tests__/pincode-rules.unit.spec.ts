import { DEFAULT_SHIPPING_RULES, parseShippingRules, ShippingRules } from "../../delivery/rules"
import { takesCod } from "../../delivery/zones"
import { isFlagged, teamAvoids } from "../pincode-rules"
import { sameCourier } from "../same-courier"

const { cod_blocked_pincodes: _a, cod_blocked_prefixes: _b, avoid_couriers: _c, ...SAVED_BEFORE } = DEFAULT_SHIPPING_RULES

describe("PIN-code rules (#117)", () => {
  it("still reads rules saved before the lists existed", () => {
    const { rules, usedDefaults } = parseShippingRules(SAVED_BEFORE)
    expect(usedDefaults).toBe(false)
    expect(rules).toMatchObject({ cod_blocked_pincodes: [], cod_blocked_prefixes: [], avoid_couriers: [] })
  })

  it("turns cash on delivery off by PIN code or prefix", () => {
    const rules = { ...DEFAULT_SHIPPING_RULES, cod_blocked_pincodes: ["560034"], cod_blocked_prefixes: ["7441"] }
    expect(takesCod("560034", rules)).toBe(false)
    expect(takesCod("744101", rules)).toBe(false)
    expect(takesCod("560035", rules)).toBe(true)
  })

  it("matches couriers however they are typed, by PIN code or prefix", () => {
    expect(sameCourier("Blue Dart Surface", "bluedart")).toBe(true)
    expect(sameCourier("Delhivery", "Blue Dart")).toBe(false)
    expect(sameCourier("Delhivery", "--")).toBe(false)
    const rules = { ...DEFAULT_SHIPPING_RULES, avoid_couriers: [{ pincode: "560034", courier: "Delhivery" }, { pincode: "560", courier: "Delhivery" }, { pincode: "682", courier: "Ekart" }] }
    expect(teamAvoids(rules, "560034")).toEqual(["Delhivery"])
    expect(teamAvoids(rules, "682001")).toEqual(["Ekart"])
    expect(teamAvoids(rules, "110001")).toEqual([])
  })

  it("checks what our team saves", () => {
    const ok = (extra: object) => ShippingRules.safeParse({ ...DEFAULT_SHIPPING_RULES, ...extra }).success
    expect(ok({ avoid_couriers: [{ pincode: "560034", courier: "Delhivery" }] })).toBe(true)
    expect(ok({ avoid_couriers: [{ pincode: "9", courier: "Delhivery" }] })).toBe(false)
    expect(ok({ avoid_couriers: [{ pincode: "560034", courier: "--" }] })).toBe(false)
    expect(ok({ cod_blocked_pincodes: ["5600"] })).toBe(false)
  })

  it("flags a PIN code only with enough parcels behind it", () => {
    expect(isFlagged(4, 4)).toBe(false)
    expect(isFlagged(5, 1)).toBe(false)
    expect(isFlagged(10, 3)).toBe(true)
  })
})
