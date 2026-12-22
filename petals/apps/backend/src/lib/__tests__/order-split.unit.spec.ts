import { allocate, groupLinesBySeller, sellerShippingTaxLines, shareOut } from "../order-group/split"

describe("groupLinesBySeller", () => {
  it("groups lines by seller in first-seen order, with no-seller lines together", () => {
    const of = (pid?: string | null) => ({ p1: { seller_id: "s1", state: "KA" }, p2: { seller_id: "s2", state: "KL" } } as Record<string, any>)[pid ?? ""] ?? { seller_id: null, state: null }
    const g = groupLinesBySeller([{ id: "a", product_id: "p2" }, { id: "b", product_id: "p1" }, { id: "c", product_id: "p2" }, { id: "d", product_id: "gone" }], of)
    expect(g.map((x) => [x.seller_id, x.lines.map((l) => l.id)])).toEqual([["s2", ["a", "c"]], ["s1", ["b"]], [null, ["d"]]])
  })
})

describe("shareOut", () => {
  it("shares by weight in whole paise and always adds up", () => {
    expect(shareOut(125, [55, 70])).toEqual([55, 70])
    const s = shareOut(100, [1, 1, 1])
    expect(s).toEqual([33.33, 33.33, 33.34])
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10)
  })

  it("falls back to equal shares when no weight is known", () => {
    expect(shareOut(10, [0, 0])).toEqual([5, 5])
    expect(shareOut(10, [])).toEqual([])
  })
})

describe("sellerShippingTaxLines", () => {
  const bag = [{ code: "CGST", rate: 3.2727, tax_rate_id: "txr_1", provider_id: "gst" }, { code: "SGST", rate: 3.2727 }, { code: "IGST", rate: 11.4546 }]
  it("keeps the total rate and splits it by the seller's state", () => {
    expect(sellerShippingTaxLines(bag, "KA", "KA").map((l) => [l.code, l.rate])).toEqual([["CGST", 9], ["SGST", 9]])
    expect(sellerShippingTaxLines(bag, "KL", "KA").map((l) => [l.code, l.rate])).toEqual([["IGST", 18]])
    expect(sellerShippingTaxLines(bag, "CH", "CH").map((l) => l.code)).toEqual(["CGST", "UTGST"])
    expect(sellerShippingTaxLines([], "KA", "KA")).toEqual([])
  })
})

describe("allocate", () => {
  it("gives each order its own total and puts any rounding on the last", () => {
    expect(allocate(3555, [2555, 1000])).toEqual([2555, 1000])
    expect(allocate(100, [33.33, 66.66])).toEqual([33.33, 66.67])
  })
})
