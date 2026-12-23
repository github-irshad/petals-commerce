import { canRecordSearch } from "../help"

describe("help searches kept for the admin (#184)", () => {
  it("keeps ordinary words", () => {
    for (const q of ["refund", "cash on delivery", "size 42", "lab report", "helpline 1915"]) expect(canRecordSearch(q)).toBe(true)
  })

  it("never keeps emails, phone numbers or long digit runs", () => {
    for (const q of ["asha@example.com", "asha [at] example.com", "9811111111", "+91 98111 11111", "98111-11111", "order 123456", "4111 1111 1111 1111", "pin 682 001"]) {
      expect(canRecordSearch(q)).toBe(false)
    }
    expect(canRecordSearch("ab")).toBe(false)
  })
})
