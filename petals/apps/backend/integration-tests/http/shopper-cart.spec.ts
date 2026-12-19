import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Bags (board #79): one account bag on every device, guest bag merged at sign-in, bag limits, no stock held.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let codes: string[]
    let kurta: string
    let tote: string
    let sizes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      regionId = (await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })).data[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      const many = Array.from({ length: 31 }, (_, i) => `S${i + 1}`)
      const { result } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [
            { title: "Kurta", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" }, manage_inventory: true, prices: [{ currency_code: "inr", amount: 1500 }] }], sales_channels: [{ id: channel }] },
            { title: "Tote", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["One"] }], variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 900 }] }], sales_channels: [{ id: channel }] },
            { title: "Bangles", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: many }], variants: many.map((s) => ({ title: s, options: { Size: s }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 100 }] })), sales_channels: [{ id: channel }] },
          ],
        },
      })
      kurta = result[0].variants[0].id
      tote = result[1].variants[0].id
      sizes = result[2].variants.map((v) => v.id)

      // 50 kurtas in stock at the store's location.
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: kurta } })
      await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 50 }] } })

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
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Bag Tester", adult: true, privacy_consent: true }, store)).data.token as string
    }
    const newBag = async (items: [string, number][]) => {
      const { data } = await api.post("/store/carts", { region_id: regionId }, store)
      for (const [variant_id, quantity] of items) await api.post(`/store/carts/${data.cart.id}/line-items`, { variant_id, quantity }, store)
      return data.cart.id as string
    }
    const lines = async (cartId: string) =>
      Object.fromEntries(((await api.get(`/store/carts/${cartId}`, store)).data.cart.items as { variant_id: string; quantity: number }[]).map((i) => [i.variant_id, i.quantity]))

    it("keeps one account bag on every device and merges the guest bag at sign-in", async () => {
      const token = await signUp("9847071111")
      expect((await api.post("/store/v1/carts/mine", {}, store).catch(fail)).status).toBe(401)
      expect((await api.post("/store/v1/carts/mine", {}, as(token))).data).toEqual({ cart_id: null })

      // Phone: a guest bag becomes the account bag.
      const phoneBag = await newBag([[kurta, 2]])
      expect((await api.post("/store/v1/carts/mine", { cart_id: phoneBag }, as(token))).data).toEqual({ cart_id: phoneBag })
      const owner = await getContainer().resolve(Modules.CART).retrieveCart(phoneBag, { select: ["customer_id"] })
      expect(owner.customer_id).toBeTruthy()

      // Laptop: its guest bag merges into the account bag, at most 10 of one item.
      const laptopBag = await newBag([[kurta, 9], [tote, 1]])
      expect((await api.post("/store/v1/carts/mine", { cart_id: laptopBag }, as(token))).data).toEqual({ cart_id: phoneBag })
      expect(await lines(phoneBag)).toEqual({ [kurta]: 10, [tote]: 1 })

      // A third device with no bag gets the same one.
      expect((await api.post("/store/v1/carts/mine", {}, as(token))).data).toEqual({ cart_id: phoneBag })

      // Someone else's account bag is never taken over.
      const other = await signUp("9847072222")
      expect((await api.post("/store/v1/carts/mine", { cart_id: phoneBag }, as(other))).data).toEqual({ cart_id: null })
      expect((await api.post("/store/v1/carts/mine", { cart_id: "not-a-cart" }, as(other)).catch(fail)).status).toBe(400)

      // Holding 10 kurtas reserves no stock: only placing the order does.
      const reservations = await getContainer().resolve(Modules.INVENTORY).listReservationItems({})
      expect(reservations).toHaveLength(0)
    })

    it("caps a bag at 10 of one item and 30 different items", async () => {
      const bag = await newBag([[tote, 10]])
      const tooMany = await api.post(`/store/carts/${bag}/line-items`, { variant_id: tote, quantity: 1 }, store).catch(fail)
      expect(tooMany.status).toBe(400)
      expect(tooMany.data.message).toBe("You can have up to 10 of one item in your bag.")
      const [line] = (await api.get(`/store/carts/${bag}`, store)).data.cart.items
      expect((await api.post(`/store/carts/${bag}/line-items/${line.id}`, { quantity: 11 }, store).catch(fail)).status).toBe(400)
      expect((await api.post(`/store/carts/${bag}/line-items/${line.id}`, { quantity: 4 }, store)).status).toBe(200)

      for (const v of sizes.slice(0, 29)) await api.post(`/store/carts/${bag}/line-items`, { variant_id: v, quantity: 1 }, store)
      const full = await api.post(`/store/carts/${bag}/line-items`, { variant_id: sizes[29], quantity: 1 }, store).catch(fail)
      expect(full.status).toBe(400)
      expect(full.data.message).toMatch(/up to 30 different items/)
      // More of something already in the bag is fine.
      expect((await api.post(`/store/carts/${bag}/line-items`, { variant_id: sizes[0], quantity: 1 }, store)).status).toBe(200)

      const created = await api.post("/store/carts", { region_id: regionId, items: [{ variant_id: tote, quantity: 11 }] }, store).catch(fail)
      expect(created.status).toBe(400)
    })
  },
})
