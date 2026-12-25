import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SUPPORT_MODULE } from "../../src/modules/support"
import { eraseShopperTickets } from "../../src/lib/support"
import { getPrivateStorage } from "../../src/lib/private-storage"
import sharp from "sharp"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// Help centre and tickets gaps (board #93): WhatsApp number, tickets by order, seller brought in.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let regionId: string
    let configId: string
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
      const sc = sbmKey.sales_channels!.find((s) => (s as { brand_config?: unknown } | null)?.brand_config)! as unknown as { id: string; brand_config: { id: string } }
      configId = sc.brand_config.id
      const sellerModule = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, name: string, state: string, pincode: string) => {
        const s = await sellerModule.createSellers({ handle, display_name: name, status: "approved", city: "x", state })
        await sellerModule.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
        return s.id as string
      }
      const sellers = { blr: await mk("blr-looms", "Bengaluru Looms", "KA", "560001"), kochi: await mk("kochi-craft", "Kochi Craft", "KL", "682001") }
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      variants = {}
      for (const [seller, title, price] of [[sellers.blr, "Saree", 2000], [sellers.kochi, "Mundu", 1500]] as const) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{ title, status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: sc.id }] }],
          },
        })
        variants[title] = result[0].variants[0].id
        const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: result[0].variants[0].id } })
        await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 10 }] } })
      }
      const user = await container.resolve(Modules.USER).createUsers({ email: "ops@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "ops@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }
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
      const token = (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string
      return { who: as(token) }
    }
    async function place(lines: string[], who: { headers: Record<string, string> }) {
      const { data } = await api.post("/store/carts", { region_id: regionId }, who)
      const cartId = data.cart.id as string
      for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variants[v], quantity: 1 }, who)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, who)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, who)
      await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_system_default" }, who)
      const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, who)
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      // Wait for the whole split: one package per seller.
      for (let i = 0; i < 60; i++) {
        const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
        if (g && g.allocations.length === lines.length) return { orderId: done.order.id as string, packages: g.allocations.map((a: Row) => a.order_id as string) }
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no order group")
    }
    const problem = async (who: { headers: Record<string, string> }, orderId?: string) => {
      const f = new FormData()
      f.append("topic", "damaged_or_wrong")
      f.append("description", "The item arrived torn along one seam.")
      f.append("reply_via", "sms")
      if (orderId) f.append("order_id", orderId)
      return (await api.post("/store/v1/tickets", f, who)).data.ticket as { id: string; reference: string }
    }

    it("keeps an optional WhatsApp number in brand settings, validated and public", async () => {
      const set = (v: unknown) => api.post(`/admin/v1/brand-configs/${configId}`, { support_whatsapp: v }, admin).catch(fail)
      expect((await set("+91 98470 12345")).data.brand_config.support_whatsapp).toBe("+919847012345")
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.support_whatsapp).toBe("+919847012345")
      expect((await set("98470-12345")).data.brand_config.support_whatsapp).toBe("+919847012345")
      for (const bad of ["12345", "+1 415 555 0100", "wa.me/919847012345", ""]) expect((await set(bad)).status).toBe(400)
      expect((await set(null)).data.brand_config.support_whatsapp).toBeNull()
    })

    it("lists tickets about one of the shopper's orders, never someone else's", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const mine = await place(["Saree"], asha.who)
      const theirs = await place(["Mundu"], ravi.who)
      const t = await problem(asha.who, mine.orderId)
      await problem(asha.who)
      const byOrder = (await api.get(`/store/v1/tickets?order_id=${mine.orderId}`, asha.who)).data
      expect(byOrder.tickets.map((x: Row) => x.id)).toEqual([t.id])
      expect((await api.get(`/store/v1/tickets?order_id=${theirs.orderId}`, asha.who)).data.tickets).toEqual([])
      expect((await api.get(`/store/v1/tickets?order_id=nope`, asha.who).catch(fail)).status).toBe(400)
      // The grievance confirmation can open My tickets only for a signed-in shopper.
      const body = { name: "Asha K", email: "asha@example.com", description: "Nobody has answered my ticket in a week." }
      expect((await api.post("/store/v1/grievances", body, asha.who)).data.grievance.id).toMatch(/^tkt_/)
      expect((await api.post("/store/v1/grievances", body, store)).data.grievance.id).toBeUndefined()
    })

    it("brings the seller of the package in and passes their answer to the shopper", async () => {
      const asha = await signUp("9833333333")
      const two = await place(["Saree", "Mundu"], asha.who)
      const t = await problem(asha.who, two.orderId)
      const ask = (body: object, id = t.id) => api.post(`/admin/v1/tickets/${id}/seller`, body, admin).catch(fail)
      expect((await ask({})).data.message).toMatch(/more than one package/)
      expect((await ask({ package_order_id: "order_NOTINTHISORDER" })).status).toBe(404)
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "seller.display_name"], filters: { id: two.packages } })
      const saree = (rows as Row[]).find((o) => o.seller?.display_name === "Bengaluru Looms")!
      const asked = (await ask({ package_order_id: saree.id })).data.ticket
      expect(asked).toMatchObject({ package_order_id: saree.id, seller: { name: "Bengaluru Looms", answer: null } })
      expect(asked.seller.asked_at).toBeTruthy()
      const shopperView = (await api.get(`/store/v1/tickets/${t.id}`, asha.who)).data.ticket
      expect(shopperView.seller).toEqual({ name: "Bengaluru Looms", answered: false })

      const answer = (b: object) => api.post(`/admin/v1/tickets/${t.id}/seller/answer`, b, admin).catch(fail)
      expect((await answer({ answer: "x" })).status).toBe(400)
      const kept = (await answer({ answer: "We can send a replacement tomorrow." })).data.ticket
      expect(kept).toMatchObject({ seller: { answer: "We can send a replacement tomorrow." }, messages: [] })
      const shared = (await answer({ answer: "Replacement ships tomorrow.", share_with_shopper: true })).data.ticket
      expect(shared.status).toBe("waiting")
      const view = (await api.get(`/store/v1/tickets/${t.id}`, asha.who)).data.ticket
      expect(view.messages).toEqual([expect.objectContaining({ from: "team", body: "Update from Bengaluru Looms: Replacement ships tomorrow." })])
      expect(view.seller).toEqual({ name: "Bengaluru Looms", answered: true })

      // Not about an order: no seller to ask. Closed tickets can't either.
      const loose = await problem(asha.who)
      expect((await ask({}, loose.id)).status).toBe(400)
      await api.post(`/store/v1/tickets/${t.id}/solve`, {}, asha.who)
      expect((await ask({ package_order_id: saree.id })).status).toBe(400)
    })

    it("exports and erases everything new on a ticket: seller answer, internal note, thread and reply photos", async () => {
      const asha = await signUp("9844444444")
      const one = await place(["Saree"], asha.who)
      const t = await problem(asha.who, one.orderId)
      await api.post(`/admin/v1/tickets/${t.id}/seller`, {}, admin)
      await api.post(`/admin/v1/tickets/${t.id}/seller/answer`, { answer: "Asha at 4B Rose Villa can keep the old one.", share_with_shopper: true }, admin)
      await api.post(`/admin/v1/tickets/${t.id}`, { admin_note: "Asha called from 98444 44444." }, admin)
      const photo = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer()
      const f = new FormData()
      f.append("body", "Thanks, here is the torn seam.")
      f.append("photos", new Blob([new Uint8Array(photo)], { type: "image/jpeg" }), "x.jpg")
      await api.post(`/store/v1/tickets/${t.id}/messages`, f, asha.who)

      const exported = (await api.get("/store/v1/account/data", asha.who)).data.support_tickets.find((x: Row) => x.reference === t.reference)
      expect(exported).toMatchObject({ seller_answer: "Asha at 4B Rose Villa can keep the old one.", photos: 1 })
      expect(exported.messages.map((m: Row) => m.from)).toEqual(["our team", "you"])

      const { data: me } = await api.get("/store/customers/me", asha.who)
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const [att] = await support.listTicketAttachments({ ticket_id: t.id })
      expect(att.message_id).toBeTruthy()
      await eraseShopperTickets(getContainer(), me.customer.id, [])
      const [row] = await support.listTickets({ id: t.id })
      expect(row).toMatchObject({ customer_id: null, seller_answer: "[Erased at the shopper's request]", admin_note: null, description: "[Erased at the shopper's request]" })
      expect((await support.listTicketMessages({ ticket_id: t.id })).every((m: Row) => m.body === "[Erased at the shopper's request]")).toBe(true)
      expect(await support.listTicketAttachments({ ticket_id: t.id })).toEqual([])
      await expect(getPrivateStorage().get(att.file_key)).rejects.toThrow()
    })
  },
})
