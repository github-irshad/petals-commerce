import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, createSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"
import { WISHLIST_MODULE } from "../../src/modules/wishlist"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Wishlist API (board #86).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]
    let ids: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id
      const { result: [otherChannel] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Other brand" }] } })
      const p = (title: string, price: number, opts: { status?: ProductStatus; channel?: string } = {}) => ({
        title,
        status: opts.status ?? ProductStatus.PUBLISHED,
        options: [{ title: "Size", values: ["M"] }],
        variants: [{ title: "M", options: { Size: "M" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: price }] }],
        sales_channels: [{ id: opts.channel ?? channel }],
      })
      const { result } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [p("Linen kurta", 1800), p("Leather tote", 4200), p("Draft scarf", 900, { status: ProductStatus.DRAFT }), p("Other store bag", 3000, { channel: otherChannel.id })],
        },
      })
      ids = Object.fromEntries(result.map((r) => [r.title, r.id]))

      codes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    async function signUp(phone: string) {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const [r] = await svc.listPhoneOtps({ phone: `+91${phone}` })
      if (r) await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Wish Tester", adult: true, privacy_consent: true }, store)).data.token as string
    }

    it("saves products to the shopper's own wishlist, newest first, and survives a new sign-in", async () => {
      const token = await signUp("9847061111")
      const other = await signUp("9847062222")
      expect((await api.get("/store/v1/wishlist", store).catch(fail)).status).toBe(401)

      expect((await api.post("/store/v1/wishlist", { product_id: ids["Linen kurta"] }, as(token))).data).toEqual({ saved: true })
      await api.post("/store/v1/wishlist", { product_id: ids["Leather tote"] }, as(token))
      // Saving twice is fine.
      await api.post("/store/v1/wishlist", { product_id: ids["Leather tote"] }, as(token))

      const list = (await api.get("/store/v1/wishlist", as(token))).data
      expect(list.count).toBe(2)
      expect(list.products.map((p: any) => p.title)).toEqual(["Leather tote", "Linen kurta"])
      expect(list.products[0]).toMatchObject({ price: 4200, handle: expect.any(String) })
      expect((await api.get("/store/v1/wishlist/ids", as(token))).data.product_ids).toEqual([ids["Leather tote"], ids["Linen kurta"]])

      // Not someone else's.
      expect((await api.get("/store/v1/wishlist", as(other))).data.count).toBe(0)
      await api.delete(`/store/v1/wishlist/${ids["Linen kurta"]}`, as(other))
      expect((await api.get("/store/v1/wishlist", as(token))).data.count).toBe(2)

      await api.delete(`/store/v1/wishlist/${ids["Linen kurta"]}`, as(token))
      expect((await api.get("/store/v1/wishlist/ids", as(token))).data.product_ids).toEqual([ids["Leather tote"]])
    })

    it("refuses products that aren't on sale in this store, and unknown ids", async () => {
      const token = await signUp("9847063333")
      const add = (product_id: string) => api.post("/store/v1/wishlist", { product_id }, as(token)).catch(fail)
      expect((await add(ids["Draft scarf"])).status).toBe(404)
      expect((await add(ids["Other store bag"])).status).toBe(404)
      expect((await add("prod_nothing")).status).toBe(404)
      expect((await add("not-a-product")).status).toBe(400)
      expect((await api.post("/store/v1/wishlist", { product_id: ids["Linen kurta"], extra: 1 }, as(token)).catch(fail)).status).toBe(400)
    })

    it("hides saved products that are no longer on sale, and is erased with the account", async () => {
      const container = getContainer()
      const token = await signUp("9847064444")
      await api.post("/store/v1/wishlist", { product_id: ids["Linen kurta"] }, as(token))
      await api.post("/store/v1/wishlist", { product_id: ids["Leather tote"] }, as(token))
      await container.resolve(Modules.PRODUCT).updateProducts(ids["Leather tote"], { status: ProductStatus.DRAFT })
      expect((await api.get("/store/v1/wishlist", as(token))).data.products.map((p: any) => p.title)).toEqual(["Linen kurta"])

      // In the data download, and gone when the account is deleted.
      expect((await api.get("/store/v1/account/data", as(token))).data.wishlist).toEqual([ids["Leather tote"], ids["Linen kurta"]])
      const customerId = (await api.get("/store/customers/me", as(token))).data.customer.id
      const svc = container.resolve(SHOPPER_AUTH_MODULE) as any
      const [row] = await svc.listPhoneOtps({ phone: "+919847064444" })
      await svc.updatePhoneOtps({ id: row.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
      await api.post("/store/v1/account/delete/code", {}, as(token))
      await api.post("/store/v1/account/delete", { code: codes.at(-1) }, as(token))
      expect(await (container.resolve(WISHLIST_MODULE) as any).listWishlistItems({ customer_id: customerId })).toHaveLength(0)
    })
  },
})
