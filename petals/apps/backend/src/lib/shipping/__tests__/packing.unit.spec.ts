import { printable } from "../label"
import { chargeableWeight, SellerPackOrder, SellerShipOrder, sellerEarnings, suggestedBox } from "../packing"
import { selfShipProvider, shippingProvider } from "../provider"

describe("pack and ship (#115)", () => {
  it("charges the higher of actual and volumetric weight", () => {
    expect(chargeableWeight({ weight: 900, length: 35, width: 25, height: 8 }, 5000)).toBe(1400)
    expect(chargeableWeight({ weight: 1800, length: 35, width: 25, height: 8 }, 5000)).toBe(1800)
    // A part gram counts as a whole one.
    expect(chargeableWeight({ weight: 1, length: 1, width: 1, height: 1 }, 6000)).toBe(1)
    expect(chargeableWeight({ weight: 1, length: 10, width: 10, height: 1 }, 6000)).toBe(17)
  })

  it("suggests a box from the products' saved sizes, stacked, and nothing where one is missing", () => {
    const shirt = { quantity: 2, weight: 300, length: 30, width: 20, height: 3 }
    const jar = { quantity: 1, weight: 150, length: 8, width: 25, height: 10 }
    expect(suggestedBox([shirt, jar])).toEqual({ weight: 750, length: 30, width: 25, height: 16 })
    expect(suggestedBox([shirt, { ...jar, height: null }])).toEqual({ weight: 750, length: null, width: null, height: null })
    expect(suggestedBox([shirt, { ...jar, weight: null }])).toMatchObject({ weight: null, height: 16 })
    expect(suggestedBox([])).toEqual({ weight: null, length: null, width: null, height: null })
    expect(suggestedBox([{ ...shirt, quantity: 500 }])).toMatchObject({ weight: 30_000, height: 200 })
  })

  it("works out what the seller gets from the fees frozen on the order", () => {
    // PRD §5: ₹1,550 → fees ₹243.08 incl. GST → ₹1,306.92.
    expect(sellerEarnings(1550, { commission_percent: 12, fixed_fee: 20, fee_gst_percent: 18 })).toEqual({
      sale_price: 1550, commission_percent: 12, commission: 186, fixed_fee: 20, fee_gst_percent: 18, fee_gst: 37.08, you_get: 1306.92,
    })
  })

  it("needs every measurement and only known fields", () => {
    const box = { method: "platform", weight: 900, length: 35, width: 25, height: 8 }
    expect(SellerPackOrder.safeParse(box).success).toBe(true)
    for (const bad of [{ ...box, weight: undefined }, { ...box, height: 0 }, { ...box, length: 201 }, { ...box, weight: 30_001 }, { ...box, method: "manual" }, { ...box, chargeable_g: 1 }]) {
      expect(SellerPackOrder.safeParse(bad).success).toBe(false)
    }
  })

  it("self-ship needs a courier and tracking number; the link is optional but https", async () => {
    expect(shippingProvider("self_ship")).toBe(selfShipProvider)
    await expect(selfShipProvider.book({ order_id: "o", details: { courier_name: "Local Courier", awb: "ab1234" } })).resolves.toEqual({ courier_name: "Local Courier", awb: "AB1234", tracking_url: "" })
    await expect(selfShipProvider.book({ order_id: "o", details: { courier_name: "Local Courier" } })).rejects.toThrow()
    expect(SellerShipOrder.safeParse({ courier_name: "Local", awb: "AB1234", tracking_url: "javascript:alert(1)" }).success).toBe(false)
    expect(SellerShipOrder.safeParse({ courier_name: "Local", awb: "AB1234", provider: "manual" }).success).toBe(false)
  })

  it("knows what the label font can print", () => {
    expect(printable("José’s flat – 2")).toBe(true)
    expect(printable("आशा")).toBe(false)
  })
})
