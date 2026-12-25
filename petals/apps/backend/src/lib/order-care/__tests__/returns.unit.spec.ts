import { returnDue, returnLineValue } from "../returns"

describe("return refund value (#45)", () => {
  it("is the share of the discounted line total", () => {
    // 2 × ₹1,000, ₹300 off the line: ₹1,700 paid, ₹850 a unit.
    expect(returnLineValue({ total: 1700, quantity: 2 }, 1)).toBe(850)
    expect(returnLineValue({ total: 1700, quantity: 2 }, 2)).toBe(1700)
    // Never more than the line, whatever quantity is asked.
    expect(returnLineValue({ total: 1700, quantity: 2 }, 5)).toBe(1700)
  })

  it("is nothing for a fully discounted (free) line", () => {
    expect(returnLineValue({ total: 0, quantity: 1 }, 1)).toBe(0)
    expect(returnLineValue({ total: Number.NaN, quantity: 1 }, 1)).toBe(0)
  })

  it("is worked out from Medusa's discounted line total, not the list price", () => {
    // ₹1,000 list price, 100% off: the line total is 0, so a return refunds nothing.
    expect(returnLineValue({ total: 0, quantity: 2 }, 2)).toBe(0)
    // 3 × ₹500 with ₹150 off: ₹450 a unit.
    expect(returnLineValue({ total: 1350, quantity: 3 }, 1)).toBe(450)
  })

  it("says when nothing is due, and refuses values that aren't numbers", () => {
    expect(returnDue([0, "0"])).toEqual({ finite: true, value: 0 })
    expect(returnDue([850, "450.5"])).toEqual({ finite: true, value: 1300.5 })
    expect(returnDue([850, Number.NaN]).finite).toBe(false)
    expect(returnDue([Infinity]).finite).toBe(false)
    expect(returnDue([undefined]).finite).toBe(false)
    expect(returnDue([-5]).finite).toBe(false)
  })
})
