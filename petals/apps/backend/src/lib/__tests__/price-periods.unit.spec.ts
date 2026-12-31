import { nextPeriod, priorPrice, type Period } from "../price-periods"

const day = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 86_400_000)
/** [amount, on sale, from day, to day] */
const periods = (...rows: [number, boolean, number, number | null][]): Period[] =>
  rows.map(([amount, on_sale, from, to], i) => ({ id: `p${i}`, amount, on_sale, from: day(from), to: to === null ? null : day(to) }))

describe("the old price next to a sale price", () => {
  it("is the regular price when nothing else happened", () => {
    expect(priorPrice(periods([2490, false, 0, null]), 1990, day(60))).toBe(2490)
  })
  it("isn't a price that was raised just before the sale", () => {
    expect(priorPrice(periods([2000, false, 0, 55], [2490, false, 55, null]), 1800, day(60))).toBe(2000)
    expect(priorPrice(periods([1700, false, 0, 55], [2490, false, 55, null]), 1800, day(60))).toBeNull()
  })
  it("forgets prices that ended more than 30 days before", () => {
    expect(priorPrice(periods([1700, false, 0, 29], [2490, false, 29, null]), 1800, day(60))).toBe(2490)
    expect(priorPrice(periods([1700, false, 0, 31], [2490, false, 31, null]), 1800, day(60))).toBeNull()
  })
  it("counts an earlier sale, so a second sale soon after isn't a reduction", () => {
    const history = periods([2490, false, 0, 40], [1990, true, 40, 45], [2490, false, 45, null])
    expect(priorPrice(history, 1990, day(60))).toBeNull()
    expect(priorPrice(history, 1790, day(60))).toBe(1990)
    expect(priorPrice(history, 1990, day(76))).toBe(2490)
  })
  it("compares a sale that goes deeper with its own earlier price", () => {
    expect(priorPrice(periods([2490, false, 0, 40], [1990, true, 40, null]), 1790, day(42))).toBe(1990)
  })
  it("keeps the old price when the product was only away for a while during the sale", () => {
    expect(priorPrice(periods([2490, false, 0, 40], [1990, true, 40, 42]), 1990, day(44))).toBe(2490)
  })
  it("uses what there is for a new product, and shows nothing without an earlier price", () => {
    expect(priorPrice(periods([2490, false, 55, null]), 1990, day(60))).toBe(2490)
    expect(priorPrice([], 1990, day(60))).toBeNull()
  })
})

describe("writing a price down", () => {
  const history = periods([2490, false, 0, null])
  it("does nothing while the price stays the same", () => {
    expect(nextPeriod(history, { variant_id: "v", amount: 2490, on_sale: false }, day(5))).toEqual({})
  })
  it("doesn't treat a raised regular price behind an unchanged price as a reduction", () => {
    expect(nextPeriod(history, { variant_id: "v", amount: 2490, on_sale: true }, day(5))).toEqual({ close: "p0", open: { amount: 2490, on_sale: true, prior_amount: null } })
  })
  it("only closes when the product comes off the shop", () => {
    expect(nextPeriod(history, { variant_id: "v", amount: null, on_sale: false }, day(5))).toEqual({ close: "p0" })
  })
  it("ignores a price read before the last one written down", () => {
    expect(nextPeriod(periods([2490, false, 6, null]), { variant_id: "v", amount: 1990, on_sale: false }, day(5))).toEqual({})
  })
})
