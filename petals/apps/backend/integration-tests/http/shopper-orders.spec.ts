import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  cancelOrderWorkflow,
  createInventoryLevelsWorkflow,
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
  createProductsWorkflow,
  markOrderFulfillmentAsDeliveredWorkflow,
} from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"

import { groupReady } from "../helpers/shop"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// The shopper's orders, one per checkout, package by package (#181, #182).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variants: Record<string, string>
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      regionId = (await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })).data[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      const sellerModule = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, state: string, pincode: string) => {
        const s = await sellerModule.createSellers({ handle, display_name: handle, status: "approved", city: "Kochi", state })
        await sellerModule.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
        return s.id as string
      }
      const sellers = { blr: await mk("blr-looms", "KA", "560001"), kochi: await mk("kochi-craft", "KL", "682001") }
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      variants = {}
      for (const [seller, title, price] of [[sellers.blr, "Saree", 2000], [sellers.kochi, "Mundu", 1500]] as const) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{ title, status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: channel }] }],
          },
        })
        variants[title] = result[0].variants[0].id
        const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: variants[title] } })
        await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 10 }] } })
      }
    })

    beforeEach(() => {
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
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
      return as((await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string)
    }
    async function place(lines: string[], who: { headers: Record<string, string> }) {
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "asha@example.com" }, who)
      const cartId = data.cart.id as string
      for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variants[v], quantity: 1 }, who)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, who)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, who)
      await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, who)
      const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, who)
      expect(done.type).toBe("order")
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      for (let i = 0; i < 80; i++) {
        const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
        if (await groupReady(groups, g)) return { orderId: done.order.id as string, group: g }
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no order group")
    }

    it("lists one order per checkout with each seller's package, newest first, for its owner only", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const first = await place(["Saree", "Mundu"], asha)
      const second = await place(["Mundu"], asha)

      const { data } = await api.get("/store/v1/orders", asha)
      expect(data).toMatchObject({ count: 2, limit: 20, offset: 0, counts: { all: 2, in_progress: 2, delivered: 0, returns: 0 } })
      expect(data.orders.map((o: Row) => o.id)).toEqual([second.orderId, first.orderId])
      const o = data.orders[1]
      expect(o.number).toMatch(/^SBM-\d{4,}$/)
      expect(o.item_count).toBe(2)
      expect(o.packages).toHaveLength(2)
      expect(o.packages.map((p: Row) => p.seller_name).sort()).toEqual(["blr-looms", "kochi-craft"])
      expect(o.packages.every((p: Row) => p.status === "placed" && p.label === "Order placed")).toBe(true)
      expect(o.packages[0].arrives_to).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      // No address, payment or other private fields in the list.
      expect(JSON.stringify(data)).not.toMatch(/Church St|9800000000/)

      // Someone else sees none of it.
      expect((await api.get("/store/v1/orders", ravi)).data).toMatchObject({ count: 0, orders: [] })
      expect((await api.get("/store/v1/orders", store).catch(fail)).status).toBe(401)
    })

    it("pages, filters by tab and shows a cancelled package as cancelled", async () => {
      const asha = await signUp("9833333333")
      const a = await place(["Mundu"], asha)
      await place(["Saree"], asha)
      await cancelOrderWorkflow(getContainer()).run({ input: { order_id: a.group.allocations[0].order_id } })

      const page1 = (await api.get("/store/v1/orders?limit=1", asha)).data
      expect(page1).toMatchObject({ count: 2, limit: 1 })
      expect(page1.orders).toHaveLength(1)
      const page2 = (await api.get("/store/v1/orders?limit=1&offset=1", asha)).data
      expect(page2.orders[0].id).toBe(a.orderId)
      expect(page2.orders[0].packages[0]).toMatchObject({ status: "cancelled", label: "Cancelled" })

      const inProgress = (await api.get("/store/v1/orders?tab=in_progress", asha)).data
      expect(inProgress.orders.map((o: Row) => o.id)).not.toContain(a.orderId)
      expect(inProgress.count).toBe(1)
      expect((await api.get("/store/v1/orders?tab=returns", asha)).data.count).toBe(0)

      expect((await api.get("/store/v1/orders?tab=lost", asha).catch(fail)).status).toBe(400)
      expect((await api.get("/store/v1/orders?limit=500", asha).catch(fail)).status).toBe(400)
    })

    it("shows one order to its owner, package by package, with address and payment (#182)", async () => {
      const asha = await signUp("9844444444")
      const ravi = await signUp("9855555555")
      const { orderId, group } = await place(["Saree", "Mundu"], asha)
      const { data } = await api.get(`/store/v1/orders/${orderId}`, asha)
      const o = data.order
      expect(o).toMatchObject({ id: orderId, number: expect.stringMatching(/^SBM-\d{4,}$/) })
      expect(o.packages).toHaveLength(2)
      expect(o.packages.map((p: Row) => p.order_id).sort()).toEqual(group.allocations.map((a: Row) => a.order_id).sort())
      const p = o.packages[0]
      expect(p).toMatchObject({ status: "placed", label: "Order placed", tracking: null, return_window_days: expect.any(Number) })
      expect(p.steps.map((s: Row) => [s.key, s.done])).toEqual([["placed", true], ["packed", false], ["shipped", false], ["delivered", false]])
      expect(p.arrives_from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(p.items[0]).toMatchObject({ quantity: 1, returnable: true })
      expect(o.address).toMatchObject({ name: "Asha K", address_1: "2 Church St", city: "Bengaluru", postal_code: "560034" })
      expect(o.payment).toMatchObject({ method: "online", cod_fee: 0, total: expect.any(Number) })
      expect(o.payment.items + o.payment.delivery - o.payment.discount).toBeCloseTo(o.payment.total, 2)

      // Not yours, a seller order's own id, nonsense, or signed out: not found / 401.
      expect((await api.get(`/store/v1/orders/${orderId}`, ravi).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/orders/${group.allocations[0].order_id}`, asha).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/orders/order_nope`, asha).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/orders/${orderId}`, store).catch(fail)).status).toBe(401)
    })

    it("follows a package from packed to delivered, with the return window", async () => {
      const asha = await signUp("9866666666")
      const { orderId } = await place(["Mundu"], asha)
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: rows } = await query.graph({ entity: "order", fields: ["id", "items.id", "items.quantity"], filters: { id: orderId } })
      const items = (rows[0] as Row).items.map((i: Row) => ({ id: i.id, quantity: Number(i.quantity) }))
      const { result: fulfilment } = await createOrderFulfillmentWorkflow(getContainer()).run({ input: { order_id: orderId, items } })
      let p = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(p.status).toBe("packed")
      await createOrderShipmentWorkflow(getContainer()).run({ input: { order_id: orderId, fulfillment_id: fulfilment.id, items, labels: [{ tracking_number: "AWB123456", tracking_url: "https://track.example.com/AWB123456", label_url: "https://track.example.com/label" }] } })
      p = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(p).toMatchObject({ status: "shipped", label: "Shipped", tracking: { number: "AWB123456", url: "https://track.example.com/AWB123456" } })
      expect((await api.get("/store/v1/orders?tab=in_progress", asha)).data.count).toBe(1)
      await markOrderFulfillmentAsDeliveredWorkflow(getContainer()).run({ input: { orderId, fulfillmentId: fulfilment.id } })
      p = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(p.status).toBe("delivered")
      expect(p.steps.every((s: Row) => s.done)).toBe(true)
      expect(p.return_until).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      const list = (await api.get("/store/v1/orders?tab=delivered", asha)).data
      expect(list.count).toBe(1)
      expect(list.orders[0].packages[0]).toMatchObject({ status: "delivered", return_until: p.return_until })
    })
  },
})
