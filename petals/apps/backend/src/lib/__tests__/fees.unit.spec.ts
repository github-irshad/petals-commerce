import { feePreview, feeRate, feesFromTerms, FeeRulesSchema, LAUNCH_FEE_RULES, orderFeeTerms, payoutFor, workOutFees, type FeeRules } from "../fees"

const LAUNCH = LAUNCH_FEE_RULES.base[0]
const parents = new Map<string, string | null>([["women", null], ["sarees", "women"], ["silk", "sarees"], ["beauty", null]])
const rules: FeeRules = {
  base: [{ up_to: null, percent: 12, fixed_fee: 20 }],
  categories: [
    { category_id: "women", bands: [{ up_to: 1000, percent: 8, fixed_fee: 10 }, { up_to: 5000, percent: 12.5, fixed_fee: 20 }, { up_to: null, percent: 10, fixed_fee: 40 }] },
    { category_id: "silk", bands: [{ up_to: null, percent: 5, fixed_fee: 0 }] },
  ],
}

describe("seller fees (#119)", () => {
  it("matches the PRD example: ₹1,550 → fees ₹243.08, you get ₹1,306.92", () => {
    expect(feePreview(1550, LAUNCH)).toEqual({ fees: 243.08, you_get: 1306.92 })
    expect(feePreview(999, LAUNCH)).toEqual({ fees: 165.06, you_get: 833.94 })
  })

  it("uses the closest category's own fees, else its parent's, else the base", () => {
    expect(feeRate(rules, parents, ["beauty"], 900)).toEqual({ percent: 12, fixed_fee: 20 })
    expect(feeRate(rules, parents, [], 900)).toEqual({ percent: 12, fixed_fee: 20 })
    expect(feeRate(rules, parents, ["sarees"], 900)).toEqual({ percent: 8, fixed_fee: 10 })
    expect(feeRate(rules, parents, ["silk"], 900)).toEqual({ percent: 5, fixed_fee: 0 })
    // In two categories: the closest match, whatever the order.
    expect(feeRate(rules, parents, ["sarees", "silk"], 900)).toEqual(feeRate(rules, parents, ["silk", "sarees"], 900))
    expect(feeRate(rules, parents, ["sarees", "silk"], 900).percent).toBe(5)
    // A loop in the category tree ends.
    expect(feeRate(rules, new Map([["a", "b"], ["b", "a"]]), ["a"], 900).percent).toBe(12)
  })

  it("picks the price band, its upper limit included", () => {
    const at = (price: number) => feeRate(rules, parents, ["sarees"], price).percent
    expect([at(1000), at(1000.01), at(5000), at(5001)]).toEqual([8, 12.5, 12.5, 10])
  })

  it("always adds up to the paisa", () => {
    for (const total of [0, 0.01, 1.005, 333.33, 999.99, 1234.56, 99999.99]) {
      for (const percent of [0, 7.25, 12, 12.5]) {
        const f = workOutFees([{ total, percent }, { total: 49.95, percent: 12 }], 20)
        const p = (n: number) => Math.round(n * 100)
        expect(p(f.sale_price) - p(f.commission) - p(f.fixed_fee) - p(f.fee_gst)).toBe(p(f.you_get))
        expect(p(f.commission) + p(f.fixed_fee) + p(f.fee_gst)).toBe(p(f.fees))
        expect(f.line_commissions.reduce((a, c) => a + p(c), 0)).toBe(p(f.commission))
      }
    }
  })

  it("freezes each item's rate, one fixed fee a package, and reads them back", () => {
    const items = [
      { id: "l1", total: 1800, quantity: 2, category_ids: ["sarees"] }, // ₹900 each: first band
      { id: "l2", total: 1550, quantity: 1, category_ids: ["beauty"] },
    ]
    const terms = orderFeeTerms(rules, parents, items)
    expect(terms).toEqual({ commission_percent: 10, fixed_fee: 20, fee_lines: [{ line_item_id: "l1", percent: 8 }, { line_item_id: "l2", percent: 12 }] })
    // 144 + 186 + 20 = 350, GST 63.
    expect(feesFromTerms(items, { ...terms, fee_gst_percent: 18 })).toMatchObject({ sale_price: 3350, line_commissions: [144, 186], line_percents: [8, 12], commission_percent: null, commission: 330, fixed_fee: 20, fee_gst: 63, fees: 413, you_get: 2937 })
  })

  it("gives the same figures in the preview and on the order", () => {
    for (const price of [333.33, 900, 1550, 5001]) {
      const terms = orderFeeTerms(rules, parents, [{ id: "l", total: price, quantity: 1, category_ids: ["sarees"] }])
      const { fees, you_get } = feesFromTerms([{ id: "l", total: price }], { ...terms, fee_gst_percent: 18 })
      expect(feePreview(price, feeRate(rules, parents, ["sarees"], price))).toEqual({ fees, you_get })
    }
  })

  it("orders from before fee versions keep their one rate", () => {
    expect(feesFromTerms([{ id: "old", total: 1550 }], { commission_percent: 12, fixed_fee: "20", fee_gst_percent: 18, fee_lines: null })).toMatchObject({ commission_percent: 12, commission: 186, you_get: 1306.92 })
    expect(orderFeeTerms(rules, parents, [])).toEqual({ commission_percent: 0, fixed_fee: 0, fee_lines: [] })
  })

  it("adds TCS and, for a seller who ships it themselves, the delivery charge (#120)", () => {
    // ₹1,550 with 5% GST inside, ₹70 delivery with 5% inside: taxable 1476.19 + 66.67 = 1542.86.
    const items = [{ total: 1550, tax_total: 73.81 }]
    const delivery = [{ total: 70, tax_total: 3.33 }]
    expect(payoutFor(1306.92, items, delivery, { has_gstin: true, can_self_ship: true })).toEqual({ delivery_charge: 70, taxable_value: 1542.86, tcs_percent: 0.5, tcs: 7.71, net: { platform: 1299.21, self_ship: 1369.21 } })
    // Cash on delivery is always our courier; no GSTIN, no TCS.
    expect(payoutFor(1306.92, items, [], { has_gstin: false, can_self_ship: false })).toMatchObject({ delivery_charge: 0, tcs_percent: 0, tcs: 0, net: { platform: 1306.92, self_ship: null } })
  })

  it("refuses fee tables that don't make sense", () => {
    const band = { up_to: null, percent: 12, fixed_fee: 20 }
    const ok = (base: unknown, categories: unknown = []) => FeeRulesSchema.safeParse({ base, categories }).success
    expect(ok([band])).toBe(true)
    expect(ok([{ ...band, up_to: 500 }, band])).toBe(true)
    expect(ok([])).toBe(false)
    expect(ok([{ ...band, up_to: 500 }])).toBe(false)
    expect(ok([band, band])).toBe(false)
    expect(ok([{ ...band, up_to: 500 }, { ...band, up_to: 500 }, band])).toBe(false)
    expect(ok([{ ...band, percent: 51 }])).toBe(false)
    expect(ok([{ ...band, percent: -1 }])).toBe(false)
    expect(ok([{ ...band, percent: 12.345 }])).toBe(false)
    expect(ok([{ ...band, extra: 1 }])).toBe(false)
    expect(ok([band], [{ category_id: "a", bands: [band] }, { category_id: "a", bands: [band] }])).toBe(false)
  })
})
