import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { openCodOrders } from "../../src/lib/order-care/open-cod"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// One cash on delivery order at a time (#270).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let signUp: (phone: string) => Promise<Who>

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 1000], ["kochi", "Mundu", 1500]])
      const codes: string[] = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
    })
    afterEach(() => jest.restoreAllMocks())

    const buy = (lines: string[], who: Who, method: "online" | "cod") => placeOrder(api, getContainer(), shop, lines, who, method)
    const refused = async (who: Who) => {
      const r = await buy(["Saree"], who, "cod").catch(fail)
      return r as unknown as { status: number; data: Row }
    }

    it("refuses a second one until every package of the first is past its return period, and leaves online payment open", async () => {
      const container = getContainer()
      const asha = await signUp("9811111111")
      const first = await buy(["Saree", "Mundu"], asha, "cod")
      const customerId = (await container.resolve(Modules.ORDER).retrieveOrder(first.orderId)).customer_id!
      expect(await openCodOrders(container, customerId)).toEqual([expect.stringMatching(/^SBM-\d+$/)])
      const no = await refused(asha)
      expect(no.status).toBe(400)
      expect(JSON.stringify(no.data)).toMatch(/once your cash on delivery order #SBM-\d+ is delivered and the return period is over/)
      // Someone else isn't affected, and paying online still works.
      await buy(["Saree"], await signUp("9822222222"), "cod")
      await buy(["Saree"], asha, "online")

      const [a, b] = first.group.allocations.map((x: Row) => x.order_id as string)
      const long = new Date(Date.now() - 10 * 86_400_000)
      for (const id of [a, b]) {
        const f = await deliver(container, id)
        expect(await openCodOrders(container, customerId)).toHaveLength(1)
        await container.resolve(Modules.FULFILLMENT).updateFulfillment(f, { delivered_at: long })
      }
      expect(await openCodOrders(container, customerId)).toEqual([])
      await buy(["Saree"], asha, "cod")
    })

    it("frees the shopper when the first is cancelled, and follows the brand's setting", async () => {
      const container = getContainer()
      const asha = await signUp("9833333333")
      const first = await buy(["Saree"], asha, "cod")
      expect((await refused(asha)).status).toBe(400)
      await api.post(`/store/v1/orders/${first.orderId}/packages/${first.group.allocations[0].order_id}/cancel`, { reason: "changed_mind" }, asha)
      await buy(["Saree"], asha, "cod")
      expect((await refused(asha)).status).toBe(400)
      const brands = container.resolve(BRAND_CONFIG_MODULE) as any
      const [brand] = await brands.listBrandConfigs({ cod_enabled: true })
      await brands.updateBrandConfigs({ id: brand.id, cod_rules: { fee: 49, max_order_total: 5000, max_open_orders: 2 } })
      await buy(["Saree"], asha, "cod")
      expect((await refused(asha)).data.message).toMatch(/your earlier cash on delivery orders are delivered/)
      await brands.updateBrandConfigs({ id: brand.id, cod_rules: { fee: 49, max_order_total: 5000, max_open_orders: 0 } })
      await buy(["Saree"], asha, "cod")
    })

    const codBag = async (who: Who) => {
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, who)
      const id = data.cart.id as string
      await api.post(`/store/carts/${id}/line-items`, { variant_id: shop.variants.Saree, quantity: 1 }, who)
      await api.post(`/store/carts/${id}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${id}`, who)
      await api.post(`/store/carts/${id}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      await api.post(`/store/v1/carts/${id}/payment-method`, { method: "cod" }, who)
      return id
    }
    const complete = (id: string, who: Who) => api.post(`/store/carts/${id}/complete`, {}, who).catch(fail) as Promise<{ status: number; data: Row }>

    it("places only one of two bags sent at the same moment", async () => {
      const container = getContainer()
      const asha = await signUp("9844444444")
      const [a, b] = [await codBag(asha), await codBag(asha)]
      const both = await Promise.all([complete(a, asha), complete(b, asha)])
      expect(both.filter((r) => r.data.type === "order")).toHaveLength(1)
      const refusedOne = both.find((r) => r.data.type !== "order")!
      expect([400, 409]).toContain(refusedOne.status)

      const customerId = (await container.resolve(Modules.ORDER).retrieveOrder(both.find((r) => r.data.type === "order")!.data.order.id)).customer_id!
      expect(await openCodOrders(container, customerId)).toHaveLength(1)
      // The one left over is still refused once the first is placed.
      const left = both[0].data.type === "order" ? b : a
      expect((await complete(left, asha)).status).toBe(400)
    })

    it("keeps the second bag out when the first is sent twice", async () => {
      const container = getContainer()
      const asha = await signUp("9866666666")
      const [a, b] = [await codBag(asha), await codBag(asha)]
      // The first request holds the lock and is still placing the order when the same bag comes in again.
      const engine = container.resolve(Modules.WORKFLOW_ENGINE) as any
      const run = engine.run.bind(engine)
      let calls = 0
      let release = () => {}
      const held = new Promise<void>((r) => (release = r))
      let started = () => {}
      const placing = new Promise<void>((r) => (started = r))
      const spy = jest.spyOn(engine, "run").mockImplementation(async (...args: any[]) => {
        if (args[0] !== "complete-cart") return run(...args)
        if (++calls === 1) {
          started()
          await held
          return run(...args)
        }
        if (args[1].input.id === a) throw new Error("Already being placed")
        return run(...args)
      })
      const first = complete(a, asha)
      await placing
      expect((await complete(a, asha)).status).toBeGreaterThanOrEqual(400)
      expect((await complete(b, asha)).status).toBe(409)
      release()
      expect((await first).data.type).toBe("order")
      spy.mockRestore()
      expect((await complete(b, asha)).status).toBe(400)
    })

    it("returns one order when the same bag is sent twice", async () => {
      const asha = await signUp("9855555555")
      const first = await buy(["Saree"], asha, "cod")
      const again = await api.post(`/store/carts/${first.cartId}/complete`, {}, asha)
      expect(again.data.order.id).toBe(first.orderId)
    })
  },
})
