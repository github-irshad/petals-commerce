import { feePreview } from "../fee-preview"

describe("feePreview", () => {
  it("matches the PRD example: ₹1,550 → fees ₹243.08, you get ₹1,306.92", () => {
    expect(feePreview(1550)).toEqual({ fees: 243.08, you_get: 1306.92 })
  })
  it("rounds to paise", () => {
    expect(feePreview(999)).toEqual({ fees: 165.06, you_get: 833.94 })
  })
})
