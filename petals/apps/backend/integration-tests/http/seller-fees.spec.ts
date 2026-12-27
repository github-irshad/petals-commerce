import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { COMMISSION_MODULE } from "../../src/modules/commission"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/admin/v1/fee-versions"
const flat = (percent: number, fixed_fee = 20) => [{ up_to: null, percent, fixed_fee }]

// Versioned seller fees by category and price (#119): one calculation from preview to order.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let admin: Who
    let kochi: Who
    let codes: string[]
    let women: string
    let sarees: string

    const variantOf = async (title: string) => {
      const { products } = (await api.get("/seller/v1/products", kochi)).data
      return products.find((p: Row) => p.title === title).variants[0]
    }
    const publish = (body: Row, who: Who = admin) => api.post(url, body, who).catch(fail)

    beforeEach(async () => {
      const container = getContainer()
      stubRazorpay()
      const product = container.resolve(Modules.PRODUCT)
      women = (await product.createProductCategories([{ name: "Women", handle: "women", is_active: true }]))[0].id
      sarees = (await product.createProductCategories([{ name: "Sarees", handle: "sarees", is_active: true, parent_category_id: women }]))[0].id
      shop = await setUpShop(container, [["kochi", "Saree", 2000, { category_ids: [sarees] }], ["kochi", "Mundu", 1500]])
      admin = await adminHeaders(container)
      const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email: "anu@kochi.test", phone: "9847012345", seller_id: shop.sellers.kochi, status: "active", email_verified_at: new Date(), role: "owner" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "anu@kochi.test" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      kochi = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
      codes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    it("starts with the launch fees; new ones reach the preview at once, and only orders placed after them", async () => {
      expect((await api.get(url, admin)).data).toMatchObject({ current: { version: "launch-2026-12-27", effective_from: null, rules: { base: flat(15), categories: [] } }, gst_percent: 18, versions: [], count: 0 })
      const who = await shopper(api, shop.store, codes)("9811111111")
      const before = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], who)
      const earnings = async (orderId: string) => (await api.get(`/seller/v1/orders/${orderId}`, kochi)).data.earnings
      const oldId = before.group.allocations[0].order_id
      const oldEarnings = await earnings(oldId)
      // 15% of ₹3,500 + ₹20, plus GST.
      expect(oldEarnings).toMatchObject({ sale_price: 3500, commission_percent: 15, commission: 525, fixed_fee: 20, fee_gst: 98.1, you_get: 2856.9 })

      // Women: 10% up to ₹1,800, 7.5% + ₹30 above it. Sarees sit under Women.
      const made = await publish({ note: "Festive rates", rules: { base: flat(12), categories: [{ category_id: women, bands: [{ up_to: 1800, percent: 10, fixed_fee: 20 }, { up_to: null, percent: 7.5, fixed_fee: 30 }] }] } })
      expect(made.status).toBe(201)
      const saree = await variantOf("Saree")
      const mundu = await variantOf("Mundu")
      // ₹150 + ₹30 = ₹180, GST ₹32.40.
      expect(saree).toMatchObject({ fees: 212.4, you_get: 1787.6 })
      expect(mundu).toMatchObject({ fees: 236, you_get: 1264 })
      // The add-product form asks before the product exists (#120): the same figures.
      const preview = (body: Row, w: Who = kochi) => api.post("/seller/v1/fees/preview", body, w).catch(fail)
      expect((await preview({ category_id: sarees, prices: [2000, 1700] })).data).toEqual({ previews: [{ price: 2000, fees: 212.4, you_get: 1787.6 }, { price: 1700, fees: 224.2, you_get: 1475.8 }] })
      for (const bad of [{}, { category_id: sarees, prices: [] }, { category_id: sarees, prices: [0] }, { category_id: sarees, prices: [100], seller_id: "x" }]) expect((await preview(bad)).status).toBe(400)
      for (const w of [who, { headers: {} }]) expect((await preview({ category_id: sarees, prices: [100] }, w)).status).toBe(401)

      const after = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], who)
      const id = after.group.allocations[0].order_id
      // 150 + 180, one fixed fee (the higher), GST on 360.
      expect(await earnings(id)).toMatchObject({ sale_price: 3500, commission_percent: null, commission: 330, fixed_fee: 30, fee_gst: 64.8, you_get: 3075.2 })
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      const [terms] = await groups.listOrderTerms({ order_id: id })
      expect(terms.fee_rule).toBe(made.data.version.id)
      expect(terms.fee_lines.map((l: Row) => l.percent).sort()).toEqual([12, 7.5])

      // One item alone: the order gives exactly what the products table said.
      const single = await placeOrder(api, getContainer(), shop, ["Saree"], who)
      expect((await earnings(single.group.allocations[0].order_id)).you_get).toBe(saree.you_get)
      // The earlier order keeps its own fees.
      expect(await earnings(oldId)).toEqual(oldEarnings)

      // Editing a price uses the category's fees too: ₹1,700 falls in the first band.
      const { products } = (await api.get("/seller/v1/products", kochi)).data
      const p = products.find((x: Row) => x.title === "Saree")
      expect((await api.post(`/seller/v1/products/${p.id}/variants/${p.variants[0].id}`, { price: 1700 }, kochi)).data.variant).toMatchObject({ fees: 224.2, you_get: 1475.8 })
    })

    it("plans fees ahead, removes a plan, and refuses anything unclear", async () => {
      const rules = { base: flat(10), categories: [] }
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
      const planned = await publish({ effective_from: day(10), rules })
      expect(planned.status).toBe(201)
      // Not in force yet.
      expect((await variantOf("Mundu")).you_get).toBe(1210.9)
      expect((await api.get(url, admin)).data).toMatchObject({ current: { version: "launch-2026-12-27" }, count: 1 })
      // Nothing may start before the latest version, or in the past.
      expect((await publish({ effective_from: day(5), rules })).status).toBe(400)
      expect((await publish({ rules })).status).toBe(400)
      expect((await api.delete(`${url}/${planned.data.version.id}`, admin)).data).toMatchObject({ deleted: true })
      expect((await publish({ effective_from: day(-1), rules })).status).toBe(400)

      const started = await publish({ rules })
      expect(started.status).toBe(201)
      expect((await variantOf("Mundu")).you_get).toBe(1299.4)
      // Fees that have applied stay on record.
      expect((await api.delete(`${url}/${started.data.version.id}`, admin).catch(fail)).status).toBe(400)
      expect((await api.delete(`${url}/feev_missing`, admin).catch(fail)).status).toBe(404)

      for (const bad of [
        {},
        { rules: { base: [], categories: [] } },
        { rules: { base: flat(60), categories: [] } },
        { rules: { base: flat(12), categories: [{ category_id: "pcat_missing", bands: flat(5) }] } },
        { rules, created_by: "someone" },
      ]) {
        expect((await publish(bad)).status).toBe(400)
      }
      // Admins only.
      for (const who of [kochi, shop.store, { headers: {} }]) {
        expect((await publish({ rules }, who)).status).toBe(401)
        expect((await api.get(url, who).catch(fail)).status).toBe(401)
        expect((await api.delete(`${url}/${started.data.version.id}`, who).catch(fail)).status).toBe(401)
      }
      expect(await (getContainer().resolve(COMMISSION_MODULE) as any).listFeeVersions({})).toHaveLength(1)
    })
  },
})
