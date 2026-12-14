import { allocateFefo, endOfMonth, monthsLeft, nextBestBefore, onSaleQuantity, statusNow, type BatchRow } from "../batches"

const now = new Date("2026-12-13T00:00:00Z")
const b = (id: string, best: string, quantity: number, status: BatchRow["status"] = "live"): BatchRow => ({ id, batch_number: id, expires_at: endOfMonth(best), quantity, status })

describe("batches", () => {
  it("expires at the end of the best-before month", () => {
    expect(endOfMonth("2028-02").toISOString()).toBe("2028-02-29T23:59:59.999Z")
  })
  it("counts months left and moves batches off sale under the minimum", () => {
    expect(monthsLeft(endOfMonth("2027-05"), now)).toBe(5)
    expect(statusNow(b("a", "2027-05", 1), 6, now)).toBe("off_sale")
    expect(statusNow(b("b", "2027-06", 1), 6, now)).toBe("live")
    expect(statusNow(b("c", "2026-11", 1), 6, now)).toBe("expired")
    expect(statusNow(b("d", "2030-01", 1, "recalled"), 6, now)).toBe("recalled")
  })
  it("stock is the sum of on-sale batches", () => {
    expect(onSaleQuantity([b("a", "2028-01", 10), b("b", "2027-01", 5, "off_sale"), b("c", "2029-01", 3)])).toBe(13)
  })
  it("takes the batch that expires first, then the next", () => {
    const batches = [b("late", "2029-01", 10), b("early", "2028-02", 4), b("off", "2027-01", 50, "off_sale")]
    expect(allocateFefo(batches, 6)).toEqual([
      { batch_id: "early", batch_number: "early", quantity: 4 },
      { batch_id: "late", batch_number: "late", quantity: 2 },
    ])
    expect(() => allocateFefo(batches, 20)).toThrow("Only 14 of 20")
  })
})

describe("nextBestBefore (product page, #151)", () => {
  it("shows the expiry of the on-sale batch that ships first", () => {
    const variants = [
      { batches: [{ expires_at: endOfMonth("2028-02"), quantity: 10, status: "live" }, { expires_at: endOfMonth("2027-03"), quantity: 0, status: "live" }] },
      { batches: [{ expires_at: endOfMonth("2027-01"), quantity: 5, status: "off_sale" }, { expires_at: endOfMonth("2027-09"), quantity: 4, status: "live" }] },
    ]
    expect(nextBestBefore({ variants })).toBe("09/2027")
    expect(nextBestBefore({ variants: [{ batches: [] }, { batches: null }] })).toBeNull()
    expect(nextBestBefore({})).toBeNull()
  })
})
