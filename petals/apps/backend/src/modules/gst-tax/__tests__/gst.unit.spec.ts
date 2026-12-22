import { normaliseState, resolveRate, splitGst, splitGstByShares } from "../gst"

const apparel = {
  id: "txr_apparel",
  rate: 18,
  name: "Apparel",
  metadata: { slab_threshold: 2500, slab_rate_at_or_below: 5 },
}
const standard = { id: "txr_std", rate: 18, name: "GST" }

describe("normaliseState", () => {
  it.each([
    ["in-kl", "KL"],
    ["IN-KL", "KL"],
    ["kl", "KL"],
    [" Mh ", "MH"],
  ])("normalises %s to %s", (input, expected) => {
    expect(normaliseState(input)).toBe(expected)
  })

  it.each([null, undefined, "", "kerala", "in-"])("returns null for %p", (input) => {
    expect(normaliseState(input as string)).toBeNull()
  })
})

describe("resolveRate", () => {
  it("uses the flat rate when there is no slab", () => {
    expect(resolveRate(standard, 999, true)).toBe(18)
  })

  it("applies the lower rate at or below the threshold (tax-inclusive price)", () => {
    expect(resolveRate(apparel, 2100, true)).toBe(5)
    // 2625 incl. 5% = 2500 before tax: still the lower slab
    expect(resolveRate(apparel, 2625, true)).toBe(5)
  })

  it("applies the higher rate above the threshold (tax-inclusive price)", () => {
    expect(resolveRate(apparel, 2626, true)).toBe(18)
    expect(resolveRate(apparel, 4990, true)).toBe(18)
  })

  it("compares the price itself when prices exclude tax", () => {
    expect(resolveRate(apparel, 2500, false)).toBe(5)
    expect(resolveRate(apparel, 2501, false)).toBe(18)
  })

  it("treats a missing rate as zero", () => {
    expect(resolveRate({ rate: null, name: "Exempt" }, 500, true)).toBe(0)
  })
})

describe("splitGst", () => {
  it("splits into CGST and SGST within the same state", () => {
    expect(splitGst(5, "KL", "KL", "txr_1")).toEqual([
      { rate_id: "txr_1", rate: 2.5, code: "CGST", name: "CGST 2.5%" },
      { rate_id: "txr_1", rate: 2.5, code: "SGST", name: "SGST 2.5%" },
    ])
  })

  it("uses IGST for another state", () => {
    expect(splitGst(18, "KL", "MH")).toEqual([
      { rate_id: undefined, rate: 18, code: "IGST", name: "IGST 18%" },
    ])
  })

  it("uses IGST while the delivery state is unknown", () => {
    expect(splitGst(18, "KL", null)[0].code).toBe("IGST")
  })

  it("returns no lines for a zero rate", () => {
    expect(splitGst(0, "KL", "KL")).toEqual([])
  })
})

describe("splitGstByShares", () => {
  it("is CGST + SGST when every part is from the delivery state", () => {
    expect(splitGstByShares(18, [{ origin: "KA", weight: 40 }, { origin: "KA", weight: 70 }], "KA").map((l) => [l.code, l.rate])).toEqual([["CGST", 9], ["SGST", 9]])
  })

  it("is IGST when no part is from the delivery state", () => {
    expect(splitGstByShares(18, [{ origin: "KL", weight: 40 }, { origin: null, weight: 70 }], "KA").map((l) => [l.code, l.rate])).toEqual([["IGST", 18]])
  })

  it("weights a mixed charge by each part, keeping the total rate", () => {
    const lines = splitGstByShares(18, [{ origin: "KA", weight: 50 }, { origin: "KL", weight: 50 }], "KA")
    expect(lines.map((l) => [l.code, l.rate])).toEqual([["CGST", 4.5], ["SGST", 4.5], ["IGST", 9]])
  })

  it("ignores empty parts and is IGST without a delivery state", () => {
    expect(splitGstByShares(18, [{ origin: "KA", weight: 0 }, { origin: "KL", weight: 10 }], "KA").map((l) => l.code)).toEqual(["IGST"])
    expect(splitGstByShares(18, [{ origin: "KA", weight: 10 }], null).map((l) => l.code)).toEqual(["IGST"])
    expect(splitGstByShares(0, [{ origin: "KA", weight: 10 }], "KA")).toEqual([])
  })
})

describe("UTGST", () => {
  it("charges CGST + UTGST within a union territory without a legislature", () => {
    expect(splitGst(5, "CH", "CH").map((l) => l.code)).toEqual(["CGST", "UTGST"])
    expect(splitGstByShares(18, [{ origin: "LA", weight: 1 }, { origin: "KL", weight: 1 }], "LA").map((l) => l.code)).toEqual(["CGST", "UTGST", "IGST"])
  })

  it("keeps SGST in Delhi, Puducherry and Jammu and Kashmir", () => {
    for (const s of ["DL", "PY", "JK"]) expect(splitGst(5, s, s).map((l) => l.code)).toEqual(["CGST", "SGST"])
  })
})
