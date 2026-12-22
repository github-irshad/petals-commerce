import { gstOrigins, type SellerState } from "../gst-origin"

const states = new Map<string, SellerState>([
  ["prod_saree", { seller_id: "sel_blr", state: "KA" }],
  ["prod_stole", { seller_id: "sel_blr", state: "KA" }],
  ["prod_mundu", { seller_id: "sel_kochi", state: "KL" }],
])
const items = [
  { id: "li_1", product_id: "prod_saree", unit_price: 1000, quantity: 1 },
  { id: "li_2", product_id: "prod_stole", unit_price: 500, quantity: 2 },
  { id: "li_3", product_id: "prod_mundu", unit_price: 3000, quantity: 1 },
  { id: "li_4", product_id: "prod_gone", unit_price: 100, quantity: 1 },
]

describe("gstOrigins", () => {
  it("gives each item its seller's state", () => {
    expect(gstOrigins(items, [], states).items).toEqual({ li_1: "KA", li_2: "KA", li_3: "KL", li_4: null })
  })

  it("shares delivery by each seller's package charge", () => {
    const charges = new Map([["sel_blr", 40], ["sel_kochi", 70], ["none", 0]])
    expect(gstOrigins(items, [{ id: "sm_1" }], states, charges).shipping.sm_1).toEqual([
      { origin: "KA", weight: 40 },
      { origin: "KL", weight: 70 },
      { origin: null, weight: 0 },
    ])
  })

  it("falls back to item value when there are no package charges", () => {
    expect(gstOrigins(items, [{ id: "sm_1" }], states, new Map()).shipping.sm_1).toEqual([
      { origin: "KA", weight: 2000 },
      { origin: "KL", weight: 3000 },
      { origin: null, weight: 100 },
    ])
  })
})
