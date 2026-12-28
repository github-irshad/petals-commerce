import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import regionIndiaPaymentCod from "../../src/migration-scripts/region-india-payment-cod"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCodRules from "../../src/migration-scripts/sbm-cod-rules"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SBM_BRAND_CONFIG } from "../../src/lib/sbm-channel"

import { groupReady } from "../helpers/shop"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Cash on delivery (board #89): offered only when every rule allows it, with the fee inside delivery.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let sellers: Record<string, string>
    let products: Record<string, string>
    let variants: Record<string, string>
    let codes: string[]

    const brand = async (update: Row) => {
      const svc = getContainer().resolve(BRAND_CONFIG_MODULE) as any
      const [b] = await svc.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle })
      await svc.updateBrandConfigs({ id: b.id, ...update })
    }

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await regionIndiaPaymentCod({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCodRules({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)
      await brand({ cod_enabled: true })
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
      sellers = { blr: await mk("blr-looms", "KA", "560001"), kochi: await mk("kochi-craft", "KL", "682001") }

      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      variants = {}
      products = {}
      for (const [seller, title, price] of [[sellers.blr, "Saree", 2000], [sellers.blr, "Silk saree", 4900], [sellers.kochi, "Mundu", 1500]] as const) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{ title, status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: channel }] }],
          },
        })
        products[title] = result[0].id
        const v = result[0].variants[0].id
        variants[title] = v
        const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: v } })
        await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 5 }] } })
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

    async function adminHeaders() {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: `mike-${Date.now()}@test.local` })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: user.email }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }
    }
    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    async function signUp(phone: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string
    }
    async function bag(lines: string[], who: { headers: Record<string, string> }) {
      const { data } = await api.post("/store/carts", { region_id: regionId }, who)
      const cartId = data.cart.id as string
      for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variants[v], quantity: 1 }, who)
      await api.post(`/store/carts/${cartId}`, { email: "asha@example.com", shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, who)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      return cartId
    }
    const cartTotals = async (cartId: string, who: { headers: Record<string, string> }) => (await api.get(`/store/carts/${cartId}?fields=total,shipping_total`, who)).data.cart as { total: number; shipping_total: number }
    async function groupFor(cartId: string) {
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      for (let i = 0; i < 80; i++) {
        const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
        if (await groupReady(groups, g)) return g
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no order group")
    }

    it("places a COD order with the fee inside delivery, shared across the sellers' orders, and no money taken", async () => {
      const asha = as(await signUp("9811111111"))
      const cartId = await bag(["Saree", "Mundu"], asha)
      const before = await cartTotals(cartId, asha)

      const { data: check } = await api.get(`/store/v1/carts/${cartId}/cod`, asha)
      expect(check.cod).toMatchObject({ available: true, selected: false, fee: 49, max_order_total: 5000, reasons: [], blocking_items: [] })
      expect(check.cod.total_with_fee).toBe(before.total + 49)

      const { data: chosen } = await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, asha)
      expect(chosen).toMatchObject({ method: "cod", cod_fee: 49, total: before.total + 49, shipping_total: before.shipping_total + 49 })
      expect(chosen.cod.selected).toBe(true)

      const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, asha)
      expect(done.type).toBe("order")
      expect(Number(done.order.total)).toBe(before.total + 49)
      const { data: orders } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "payment_collections.payments.provider_id", "payment_collections.payments.captured_at"], filters: { id: done.order.id } })
      const payment = (orders[0] as Row).payment_collections[0].payments[0]
      expect(payment.provider_id).toBe("pp_cod_cod")
      expect(payment.captured_at).toBeFalsy() // cash is collected on delivery

      const group = await groupFor(cartId)
      const terms = await (getContainer().resolve(ORDER_GROUP_MODULE) as any).listOrderTerms({ order_group_id: group.id })
      expect(terms).toHaveLength(2)
      expect(terms.every((t: Row) => t.cod === true)).toBe(true)
      expect(terms.reduce((a: number, t: Row) => a + Number(t.cod_fee), 0)).toBeCloseTo(49, 2)
      const { data: conf } = await api.get(`/store/v1/orders/${done.order.id}/confirmation`, asha)
      expect(conf.confirmation).toMatchObject({ status: "placed", cod: true, total: before.total + 49 })
      // Opened before the last package's terms are saved: it waits, and never calls a cash order paid (#272).
      await (getContainer().resolve(ORDER_GROUP_MODULE) as any).deleteOrderTerms(terms[0].id)
      expect((await api.get(`/store/v1/orders/${done.order.id}/confirmation`, asha)).data.confirmation).toMatchObject({ status: "pending" })
    })

    it("switching back to online removes the fee, and a bag on COD can't start another payment", async () => {
      const asha = as(await signUp("9822222222"))
      const cartId = await bag(["Saree"], asha)
      const before = await cartTotals(cartId, asha)
      await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, asha)
      const { data: c } = await api.get(`/store/carts/${cartId}?fields=payment_collection.id`, asha)
      const pc = c.cart.payment_collection.id
      // Medusa's own route can't make a COD session, and can't start another payment while the bag is on COD.
      expect((await api.post(`/store/payment-collections/${pc}/payment-sessions`, { provider_id: "pp_cod_cod" }, asha).catch(fail)).status).toBe(400)
      expect((await api.post(`/store/payment-collections/${pc}/payment-sessions`, { provider_id: "pp_system_default" }, asha).catch(fail)).status).toBe(400)

      const { data: online } = await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "online" }, asha)
      expect(online).toMatchObject({ method: "online", cod_fee: 0, total: before.total, shipping_total: before.shipping_total })
      const { data: pc2 } = await api.post("/store/payment-collections", { cart_id: cartId }, asha)
      expect((await api.post(`/store/payment-collections/${pc2.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, asha)).status).toBe(200)
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, asha)).data.type).toBe("order")
    })

    it("says why COD isn't available and which items block it", async () => {
      const asha = as(await signUp("9833333333"))
      const cartId = await bag(["Saree", "Mundu"], asha)
      const reasons = async () => (await api.get(`/store/v1/carts/${cartId}/cod`, asha)).data.cod as Row
      const productModule = getContainer().resolve(Modules.PRODUCT)

      // One product off (admin metadata is text).
      await productModule.updateProducts(products.Mundu, { metadata: { cod_allowed: "false" } })
      let r = await reasons()
      expect(r.available).toBe(false)
      expect(r.blocking_items.map((b: Row) => b.title)).toEqual(["Mundu"])
      expect(r.reasons[0].message).toMatch(/Not available for Mundu/)
      expect((await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, asha).catch(fail)).status).toBe(400)
      await productModule.updateProducts(products.Mundu, { metadata: { cod_allowed: "" } })

      // A category off.
      const [cat] = await productModule.createProductCategories([{ name: "Handloom", handle: "handloom-cod", metadata: { cod_allowed: "false" } }])
      await productModule.updateProducts(products.Saree, { category_ids: [cat.id] })
      expect((await reasons()).blocking_items.map((b: Row) => b.title)).toEqual(["Saree"])
      await productModule.updateProducts(products.Saree, { category_ids: [] })

      // A seller off.
      const admin = await adminHeaders()
      expect((await api.post(`/admin/v1/sellers/${sellers.kochi}/cod`, { cod_allowed: false }, asha).catch(fail)).status).toBe(401)
      expect((await api.post(`/admin/v1/sellers/${sellers.kochi}/cod`, { cod_allowed: false }, admin)).data.seller.cod_allowed).toBe(false)
      expect((await reasons()).blocking_items.map((b: Row) => b.title)).toEqual(["Mundu"])
      await api.post(`/admin/v1/sellers/${sellers.kochi}/cod`, { cod_allowed: true }, admin)

      // Over the limit (fee included).
      await brand({ cod_rules: { fee: 49, max_order_total: 3000 } })
      r = await reasons()
      expect(r.reasons.map((x: Row) => x.code)).toEqual(["over_limit"])
      expect(r.reasons[0].message).toMatch(/up to ₹3,000/)
      await brand({ cod_rules: { fee: 49, max_order_total: 5000 } })

      // The shopper is blocked from COD.
      const { data: me } = await api.get("/store/customers/me", asha)
      await getContainer().resolve(Modules.CUSTOMER).updateCustomers(me.customer.id, { metadata: { cod_blocked: "true" } })
      expect((await reasons()).reasons.map((x: Row) => x.code)).toEqual(["account"])
      await getContainer().resolve(Modules.CUSTOMER).updateCustomers(me.customer.id, { metadata: { cod_blocked: "" } })

      // Brand switch off.
      await brand({ cod_enabled: false })
      expect((await reasons()).reasons.map((x: Row) => x.code)).toEqual(["not_offered"])
    })

    it("re-checks the rules when the order is placed", async () => {
      const asha = as(await signUp("9844444444"))
      const cartId = await bag(["Saree"], asha)
      await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, asha)
      await brand({ cod_enabled: false })
      const res = await api.post(`/store/carts/${cartId}/complete`, {}, asha).catch(fail)
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/isn't offered/)
      await brand({ cod_enabled: true })
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, asha)).data.type).toBe("order")
    })

    it("is the owner's bag only", async () => {
      const asha = as(await signUp("9855555555"))
      const ravi = as(await signUp("9866666666"))
      const cartId = await bag(["Saree"], asha)
      expect((await api.get(`/store/v1/carts/${cartId}/cod`, ravi).catch(fail)).status).toBe(404)
      expect((await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, ravi).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/carts/${cartId}/cod`, store).catch(fail)).status).toBe(401)
      expect((await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cash" }, asha).catch(fail)).status).toBe(400)
      // Admin-only flags: no customer metadata from shoppers.
      expect((await api.post("/store/customers", { email: "x@example.com", metadata: { cod_blocked: "" } }, asha).catch(fail)).status).toBe(400)
      // A shopper can't put their own bag on COD through bag metadata.
      expect((await api.post(`/store/carts/${cartId}`, { metadata: { sbm_payment: "cod" } }, asha).catch(fail)).status).toBe(400)
    })
  },
})
