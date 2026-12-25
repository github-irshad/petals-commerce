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
import { notifyShopperOrder } from "../../src/lib/notifications/shopper-orders"

import { groupReady } from "../helpers/shop"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>

// Order emails to the shopper (board #46): to the confirmed email only, once per event.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variants: Record<string, string>
    let codes: string[]
    let sent: Row[]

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
        const s = await sellerModule.createSellers({ handle, display_name: handle, status: "approved", city: "x", state })
        await sellerModule.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
        return s.id as string
      }
      const sellers = { blr: await mk("blr-looms", "KA", "560001"), kochi: await mk("kochi-craft", "KL", "682001") }
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      variants = {}
      for (const [seller, title, price] of [[sellers.blr, "Saree <b>", 2000], [sellers.kochi, "Mundu", 1500]] as const) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{ title, status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: channel }] }],
          },
        })
        variants[title.split(" ")[0]] = result[0].variants[0].id
        const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: result[0].variants[0].id } })
        await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 10 }] } })
      }
    })

    beforeEach(() => {
      codes = []
      sent = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        if (String(n.template).startsWith("shopper-order") || String(n.template).startsWith("shopper-return")) sent.push(n)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    async function signUp(phone: string, confirmedEmail?: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      const who = as((await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string)
      if (confirmedEmail) {
        // As after email verification (#34): only then is customer.email set.
        const { data } = await api.get("/store/customers/me", who)
        await getContainer().resolve(Modules.CUSTOMER).updateCustomers(data.customer.id, { email: confirmedEmail })
      }
      return who
    }
    async function place(lines: string[], who: { headers: Record<string, string> }) {
      // The address-book email typed at checkout is never used for order emails.
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "typed-at-checkout@example.com" }, who)
      const cartId = data.cart.id as string
      for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variants[v], quantity: 1 }, who)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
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
    const waitFor = async (template: string, n = 1) => {
      for (let i = 0; i < 40; i++) {
        if (sent.filter((s) => s.template === template).length >= n) return sent.filter((s) => s.template === template)
        await new Promise((r) => setTimeout(r, 250))
      }
      return sent.filter((s) => s.template === template)
    }

    it("emails the order confirmation with every package to the confirmed email, once", async () => {
      const asha = await signUp("9811111111", "asha@example.com")
      const { orderId, group } = await place(["Saree", "Mundu"], asha)
      const [mail] = await waitFor("shopper-order-placed")
      expect(mail).toMatchObject({ to: "asha@example.com", channel: "email", idempotency_key: `shopper-order:placed:${orderId}` })
      expect(mail.data.order_number).toMatch(/^SBM-\d{4,}$/)
      expect(mail.data.packages).toHaveLength(2)
      expect(mail.data.order_id).toBe(orderId)
      // A redelivered event sends nothing new.
      await notifyShopperOrder(getContainer(), "placed", orderId)
      const stored = await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ idempotency_key: `shopper-order:placed:${orderId}` } as never)
      expect(stored).toHaveLength(1)
      expect(group.allocations).toHaveLength(2)
    })

    it("sends nothing without a confirmed email (never the one typed at checkout)", async () => {
      const ravi = await signUp("9822222222")
      await place(["Mundu"], ravi)
      await new Promise((r) => setTimeout(r, 2000))
      expect(sent).toEqual([])
    })

    it("emails shipped, delivered and cancelled for each package", async () => {
      const asha = await signUp("9833333333", "asha3@example.com")
      const { orderId } = await place(["Mundu"], asha)
      await waitFor("shopper-order-placed")
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: rows } = await query.graph({ entity: "order", fields: ["id", "items.id", "items.quantity"], filters: { id: orderId } })
      const items = (rows[0] as Row).items.map((i: Row) => ({ id: i.id, quantity: Number(i.quantity) }))
      const { result: f } = await createOrderFulfillmentWorkflow(getContainer()).run({ input: { order_id: orderId, items } })
      await createOrderShipmentWorkflow(getContainer()).run({ input: { order_id: orderId, fulfillment_id: f.id, items, labels: [{ tracking_number: "AWB1", tracking_url: "https://t.example.com/1", label_url: "https://t.example.com/l" }] } })
      const [shipped] = await waitFor("shopper-order-shipped")
      expect(shipped).toMatchObject({ to: "asha3@example.com", idempotency_key: `shopper-order:shipped:${f.id}` })
      expect(shipped.data.packages[0].items).toEqual(["Mundu"])
      await markOrderFulfillmentAsDeliveredWorkflow(getContainer()).run({ input: { orderId, fulfillmentId: f.id } })
      expect(await waitFor("shopper-order-delivered")).toHaveLength(1)

      const second = await place(["Mundu"], asha)
      await cancelOrderWorkflow(getContainer()).run({ input: { order_id: second.group.allocations[0].order_id } })
      const [cancelled] = await waitFor("shopper-order-cancelled")
      expect(cancelled.data.order_id).toBe(second.orderId)
    })
  },
})
