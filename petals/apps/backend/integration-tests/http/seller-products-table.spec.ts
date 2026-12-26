import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { declare } from "../helpers/declaration"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

function tokenFor(container: MedusaContainer, actorType: string, actorId: string, identityId: string) {
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return {
    headers: {
      authorization: `Bearer ${generateJwtToken(
        { actor_id: actorId, actor_type: actorType, auth_identity_id: identityId, app_metadata: {} },
        { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
      )}`,
    },
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let catId: string

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      for (const s of [a, b]) {
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
      }
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))
      const [cat] = await container.resolve(Modules.PRODUCT).createProductCategories([{ name: "Sarees", handle: "sarees", is_active: true }])
      catId = cat.id
    })

    const create = async (title: string, sizes: [string, string, number, number][], who = seller) =>
      (
        await api.post(
          "/seller/v1/products",
          {
            title,
            category_id: catId,
            options: [{ title: "Size", values: sizes.map((s) => s[0]) }],
            variants: sizes.map(([size, sku, price, quantity]) => ({ title: size, options: { Size: size }, sku, price, quantity })),
          },
          who
        )
      ).data.product.id as string
    const goLive = async (id: string) => {
      await declare(api, id, admin, 3000)
      await api.post(`/seller/v1/products/${id}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${id}/listing/decision`, { action: "approve" }, admin)
    }
    const list = async (qs = "") => (await api.get(`/seller/v1/products${qs}`, seller)).data

    it("lists products by tab and search, with stock, MRP and what the seller gets", async () => {
      const kurta = await create("Linen kurta", [["S", "LK-S", 1550, 4], ["M", "LK-M", 1550, 0]])
      const saree = await create("Kasavu saree", [["Free", "KS-FREE", 2490, 9]])
      await create("Draft dupatta", [["Free", "DD-1", 900, 2]])
      await create("Not mine", [["Free", "NM-1", 500, 1]], other)
      await goLive(kurta)
      await declare(api, saree, admin, 3000)
      await api.post(`/seller/v1/products/${saree}/submit`, {}, seller)

      const all = await list()
      expect(all.count).toBe(3)
      expect(all.tabs).toEqual({ draft: 1, pending: 1, live: 1, sent_back: 0, inactive: 0 })
      const k = all.products.find((p: { id: string }) => p.id === kurta)
      expect(k.listing.status).toBe("live")
      expect(k.variants).toEqual([
        expect.objectContaining({ title: "S", sku: "LK-S", price: 1550, mrp: 3000, stock: 4, fees: 243.08, you_get: 1306.92 }),
        expect.objectContaining({ title: "M", sku: "LK-M", stock: 0 }),
      ])

      expect((await list("?status=live")).products.map((p: { title: string }) => p.title)).toEqual(["Linen kurta"])
      expect((await list("?status=pending")).products.map((p: { title: string }) => p.title)).toEqual(["Kasavu saree"])
      expect((await list("?q=ks-fr")).products.map((p: { title: string }) => p.title)).toEqual(["Kasavu saree"]) // by SKU
      expect((await list("?q=linen")).count).toBe(1)
      expect((await list("?q=not mine")).count).toBe(0)
      expect((await list("?limit=1&offset=1")).products).toHaveLength(1)
    })

    it("saves packed weight and size per variant, flags what is missing, and locks it under review (#207)", async () => {
      const box = { weight: 400, length: 30, width: 25, height: 5 }
      const post = (variant: object) =>
        api.post("/seller/v1/products", { title: "Linen kurta", category_id: catId, options: [{ title: "Size", values: ["S", "M"] }], variants: [{ title: "S", options: { Size: "S" }, price: 1550, quantity: 4, ...variant }, { title: "M", options: { Size: "M" }, price: 1550, quantity: 4 }] }, seller)
      for (const bad of [{ weight: 0 }, { weight: 1.5 }, { weight: 30_001 }, { weight: -5 }, { length: 30 }, { ...box, height: 201 }, { ...box, weight: "400" }]) {
        expect((await post(bad).catch(fail)).status).toBe(400)
      }
      const id = (await post(box)).data.product.id as string
      const rows = async () => (await list()).products[0].variants
      let [s, m] = await rows()
      expect(s).toMatchObject({ ...box, package_missing: false })
      expect(m).toMatchObject({ weight: null, length: null, package_missing: true })
      expect((await api.get(`/seller/v1/products/${id}`, seller)).data.product.variants.find((v: { title: string }) => v.title === "S")).toMatchObject(box)

      await goLive(id)
      const todo = async () => (await api.get("/seller/v1/dashboard", seller)).data.dashboard.todos.find((t: { kind: string }) => t.kind === "package_size")
      expect(await todo()).toMatchObject({ title: "Add package weight and size to 1 product" })
      const edit = (body: object, who = seller) => api.post(`/seller/v1/products/${id}/variants/${m.id}`, body, who)
      expect((await edit({ length: 30, width: 25 }).catch(fail)).status).toBe(400)
      expect((await edit(box, other).catch(fail)).status).toBe(404)
      // Live: saved straight away, no new review.
      expect((await edit(box)).data).toMatchObject({ variant: box, back_to_review: false })
      ;[s, m] = await rows()
      expect(m).toMatchObject({ ...box, price: 1550, stock: 4, package_missing: false })
      expect((await list()).products[0].listing.status).toBe("live")
      expect(await todo()).toBeUndefined()

      // Under review nothing Mike looks at may change.
      const draft = await create("Silk saree", [["Free", "SS-1", 2490, 1]])
      await declare(api, draft, admin, 3000)
      await api.post(`/seller/v1/products/${draft}/submit`, {}, seller)
      const pending = (await list("?status=pending")).products.find((p: { id: string }) => p.id === draft)
      expect((await api.post(`/seller/v1/products/${draft}/variants/${pending.variants[0].id}`, box, seller).catch(fail)).status).toBe(400)
    })

    it("edits stock and price in place; a big price change goes back to review; a sale stays", async () => {
      const kurta = await create("Linen kurta", [["S", "LK-S", 1550, 4]])
      await goLive(kurta)
      const variantId = (await list()).products[0].variants[0].id
      const edit = (body: object, who = seller) => api.post(`/seller/v1/products/${kurta}/variants/${variantId}`, body, who)

      const stock = await edit({ quantity: 12 })
      expect(stock.data).toMatchObject({ variant: { stock: 12 }, back_to_review: false })
      expect((await list()).products[0].variants[0].stock).toBe(12)

      // An admin sale on this product.
      await api.post("/admin/price-lists", { title: "Onam", description: "Onam", type: "sale", status: "active", prices: [{ variant_id: variantId, currency_code: "inr", amount: 1400 }] }, admin)

      const small = await edit({ price: 1700 })
      expect(small.data).toMatchObject({ variant: { price: 1700, you_get: 1435.68 }, back_to_review: false })
      expect((await list()).products[0].listing.status).toBe("live")
      // The sale price list price is untouched.
      const { data: pl } = await api.get(`/admin/price-lists?fields=prices.amount`, admin)
      expect(pl.price_lists[0].prices.map((p: { amount: number }) => p.amount)).toEqual([1400])

      expect((await edit({ price: 3500 }).catch(fail)).status).toBe(400) // above MRP ₹3,000
      const big = await edit({ price: 2600 })
      expect(big.data.back_to_review).toBe(true)
      await new Promise((r) => setTimeout(r, 1500))
      expect((await list()).products[0].listing.status).toBe("pending")

      // Other sellers, bad values.
      expect((await edit({ quantity: 1 }, other).catch(fail)).status).toBe(404)
      expect((await edit({ quantity: -1 }).catch(fail)).status).toBe(400)
      expect((await api.get("/seller/v1/products?status=archived", seller).catch(fail)).status).toBe(400)
    })
  },
})
