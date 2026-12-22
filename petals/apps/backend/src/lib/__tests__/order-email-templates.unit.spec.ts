import { renderTemplate } from "../notifications/templates"

describe("shopper order emails (#46)", () => {
  const base = { order_number: "SBM-1042", order_id: "order_01ABC", first_name: "Asha", total: 3549, cod: false }

  it("confirms the order with each package, and links to the order page", () => {
    process.env.STOREFRONT_URL = "https://selectedbymike.in/in"
    const r = renderTemplate("shopper-order-placed", {
      ...base,
      packages: [
        { seller: "Kochi Looms", items: ["Kasavu saree"], arrives_to: "2026-12-29" },
        { seller: "Blr Craft", items: ["Mundu × 2"], arrives_to: null },
      ],
    })
    expect(r.subject).toBe("Order #SBM-1042 is confirmed")
    expect(r.text).toContain("Package 1: Kasavu saree, from Kochi Looms. Arrives by Tue, 29 Dec.")
    expect(r.text).toContain("Package 2: Mundu × 2, from Blr Craft.")
    expect(r.text).toContain("https://selectedbymike.in/in/account/orders/details/order_01ABC")
    expect(r.text).toContain("Hand-picked by Mike")
    expect(r.text).not.toMatch(/Seller Centre/)
  })

  it("says to pay on delivery for COD and never trusts the order id or names as markup", () => {
    const r = renderTemplate("shopper-order-placed", { ...base, cod: true, order_id: "order_1\"><script>", packages: [{ seller: "<img src=x>", items: ["<b>Saree</b>"] }] })
    expect(r.text).toContain("to pay on delivery")
    expect(r.html).not.toContain("<script>")
    expect(r.html).not.toContain("<img src=x>")
    expect(r.html).toContain("&lt;b&gt;Saree&lt;/b&gt;")
    expect(r.html).toContain("/account/orders/details/order_1script")
  })

  it("has shopper wording for every step", () => {
    const one = { ...base, packages: [{ seller: "Kochi Looms", items: ["Kasavu saree"], arrives_to: "2026-12-29" }] }
    expect(renderTemplate("shopper-order-shipped", one).subject).toBe("Your package from order #SBM-1042 has shipped")
    expect(renderTemplate("shopper-order-delivered", one).text).toContain("Kasavu saree from Kochi Looms was delivered.")
    expect(renderTemplate("shopper-order-cancelled", one).text).toContain("will be refunded")
    expect(renderTemplate("shopper-order-cancelled", { ...one, cod: true }).text).toContain("Nothing was charged")
    expect(renderTemplate("shopper-return-requested", one).subject).toContain("return request")
    expect(renderTemplate("shopper-return-received", one).text).toContain("Kochi Looms has received your return")
  })
})
