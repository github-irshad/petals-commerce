import { hideCartAddressMetadata, stripAddressMetadata } from "../address-guard"

const gstin = "29ABCDE1234F1Z5"
const address = () => ({ company: "Asha Textiles", province: "KA", metadata: { gstin } })

describe("stripAddressMetadata", () => {
  it("removes address metadata wherever it sits in a response", () => {
    const body = {
      cart: { billing_address: address(), shipping_address: address(), metadata: { keep: 1 } },
      parent: { billing_address: address() },
      orders: [{ billing_address: address() }],
      deep: { a: { b: [{ shipping_address: address() }] } },
    }
    stripAddressMetadata(body)
    expect(JSON.stringify(body)).not.toContain(gstin)
    expect(body.cart.metadata).toEqual({ keep: 1 })
    expect(body.cart.billing_address).toEqual({ company: "Asha Textiles", province: "KA" })
  })

  it("leaves other values alone", () => {
    for (const v of [null, undefined, 1, "x", [1, 2]]) expect(() => stripAddressMetadata(v)).not.toThrow()
  })
})

describe("hideCartAddressMetadata", () => {
  it("strips the JSON sent by the route, e.g. a deleted line item's parent cart", () => {
    const sent: unknown[] = []
    const res = { json: (b: unknown) => (sent.push(b), res) } as any
    const next = jest.fn()
    hideCartAddressMetadata({} as any, res, next)
    expect(next).toHaveBeenCalled()
    res.json({ id: "cali_1", object: "line-item", deleted: true, parent: { id: "cart_1", billing_address: address() } })
    expect(JSON.stringify(sent[0])).not.toContain(gstin)
  })
})
