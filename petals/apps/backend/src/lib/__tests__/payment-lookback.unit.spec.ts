import { lookbackDays } from "../payment-lookback"

describe("how far back the payment checks look", () => {
  const at = (time: string) => lookbackDays(new Date(`2027-01-05T${time}:00Z`), 15, 0.25)
  it("is short on most runs, 3 days once an hour and 10 days once a day", () => {
    expect([at("10:17"), at("21:32")]).toEqual([0.25, 0.25])
    expect([at("10:02"), at("00:02")]).toEqual([3, 3])
    expect(at("21:02")).toBe(10)
  })
})
