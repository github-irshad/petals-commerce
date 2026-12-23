import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import sharp from "sharp"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SUPPORT_MODULE } from "../../src/modules/support"
import { getPrivateStorage } from "../../src/lib/private-storage"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// Report a problem (board #185): signed-in shoppers, their own orders only, up to 3 private photos.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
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
        const s = await sellerModule.createSellers({ handle, display_name: handle, status: "approved", city: "x", state })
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
      const { data } = await api.get("/store/customers/me", as(token))
      return { who: as(token), customerId: data.customer.id as string }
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
      expect(done.type).toBe("order")
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      for (let i = 0; i < 40; i++) {
        const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
        if (g) return { orderId: done.order.id as string, group: g }
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no order group")
    }
    const photo = async (withGps = false) => {
      let img = sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 200, g: 120, b: 80 } } }).jpeg()
      if (withGps) img = img.withMetadata({ exif: { IFD0: { Copyright: "secret-exif-marker" } } })
      return img.toBuffer()
    }
    const form = (fields: Record<string, string>, files: { buf: Buffer; name?: string; type?: string }[] = []) => {
      const f = new FormData()
      for (const [k, v] of Object.entries(fields)) f.append(k, v)
      for (const file of files) f.append("photos", new Blob([new Uint8Array(file.buf)], { type: file.type ?? "image/jpeg" }), file.name ?? "IMG_0001.jpg")
      return f
    }
    const send = (who: { headers: Record<string, string> }, f: FormData) => api.post("/store/v1/tickets", f, who).catch(fail)
    const base = { topic: "damaged_or_wrong", description: "The belt buckle arrived scratched on one side.", reply_via: "sms" }

    it("files a problem about the shopper's own package and item with re-encoded private photos", async () => {
      const asha = await signUp("9811111111")
      const { orderId, group } = await place(["Saree", "Mundu"], asha.who)
      const pkg = group.allocations[0].order_id as string
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "items.id"], filters: { id: pkg } })
      const item = (rows[0] as Row).items[0].id as string

      const res = await send(asha.who, form({ ...base, order_id: orderId, package_order_id: pkg, line_item_id: item }, [{ buf: await photo(true) }, { buf: await photo() }]))
      expect(res.status).toBe(201)
      expect(res.data.ticket).toMatchObject({ reference: expect.stringMatching(/^T-\d{4,}$/), photos: 2, reply_via: "sms" })

      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const [t] = await support.listTickets({ customer_id: asha.customerId }, { relations: ["attachments"] })
      expect(t).toMatchObject({ type: "problem", status: "new", topic: "damaged_or_wrong", order_id: orderId, package_order_id: pkg, line_item_id: item, contact_phone: expect.any(String) })
      expect(t.order_number).toMatch(/^SBM-\d{4,}$/)
      expect(t.attachments).toHaveLength(2)
      const a = t.attachments[0]
      expect(a.file_key).toMatch(new RegExp(`^support/${t.id}/[0-9a-f-]{36}\\.webp\\.enc$`))
      expect(a.file_key).not.toContain("IMG_0001")
      // Stored encrypted; the admin download is the re-encoded WebP without the original metadata.
      const raw = await getPrivateStorage().get(a.file_key)
      expect(raw.subarray(0, 5).toString()).toBe("SBMF1")
      const file = await api.get(`/admin/v1/tickets/${t.id}/attachments/${a.id}`, { ...admin, responseType: "arraybuffer" })
      expect(file.headers["content-type"]).toContain("image/webp")
      expect(file.headers["content-disposition"]).toMatch(/^attachment;/)
      expect(file.headers["cache-control"]).toBe("no-store")
      const bytes = Buffer.from(file.data)
      expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP")
      expect(bytes.toString("latin1")).not.toContain("secret-exif-marker")

      // The photo must belong to the ticket in the URL; shoppers can't download.
      const other = await support.createTickets({ type: "problem", sales_channel_id: "sc_x", description: "Another ticket for the URL check.", acknowledge_by: new Date(), resolve_by: new Date() })
      expect((await api.get(`/admin/v1/tickets/${other.id}/attachments/${a.id}`, admin).catch(fail)).status).toBe(404)
      expect((await api.get(`/admin/v1/tickets/${t.id}/attachments/${a.id}`, asha.who).catch(fail)).status).toBe(401)

      // Listed in admin as a problem with its topic and photos.
      const list = (await api.get("/admin/v1/tickets?type=problem&status=open", admin)).data
      expect(list.tickets.find((x: Row) => x.id === t.id)).toMatchObject({ topic_label: "Damaged or wrong item", attachments: [expect.objectContaining({ mime_type: "image/webp" }), expect.anything()] })
    })

    it("never links someone else's order, package or item", async () => {
      const asha = await signUp("9822222222")
      const ravi = await signUp("9833333333")
      const mine = await place(["Saree"], asha.who)
      const theirs = await place(["Mundu", "Saree"], ravi.who)
      const theirPkg = theirs.group.allocations[0].order_id as string
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "items.id"], filters: { id: theirPkg } })
      const theirItem = (rows[0] as Row).items[0].id as string
      const myPkg = mine.group.allocations[0].order_id as string

      expect((await send(asha.who, form({ ...base, order_id: theirs.orderId }))).status).toBe(404)
      expect((await send(asha.who, form({ ...base, order_id: mine.orderId, package_order_id: theirPkg }))).status).toBe(404)
      expect((await send(asha.who, form({ ...base, order_id: mine.orderId, package_order_id: myPkg, line_item_id: theirItem }))).status).toBe(404)
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      expect(await support.listTickets({ customer_id: asha.customerId })).toHaveLength(0)
      // Not about an order is fine.
      expect((await send(asha.who, form({ ...base, topic: "account" }))).status).toBe(201)
    })

    it("refuses guests, bad fields, bad files and too many photos", async () => {
      expect((await send(store, form(base))).status).toBe(401)
      const asha = await signUp("9844444444")
      expect((await send(asha.who, form({ ...base, description: "Too short" }))).status).toBe(400)
      expect((await send(asha.who, form({ ...base, topic: "refund_now" }))).status).toBe(400)
      expect((await send(asha.who, form({ ...base, status: "resolved" }))).status).toBe(400)
      expect((await send(asha.who, form({ ...base, line_item_id: "ordli_X" }))).status).toBe(400)
      // Email replies need a confirmed email on the account.
      expect((await send(asha.who, form({ ...base, reply_via: "email" }))).data.message).toMatch(/confirm an email/)
      // Checked by bytes: an SVG or script named .jpg is refused.
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      expect((await send(asha.who, form(base, [{ buf: svg, name: "x.jpg" }]))).status).toBe(400)
      const p = await photo()
      const four = await send(asha.who, form(base, [{ buf: p }, { buf: p }, { buf: p }, { buf: p }]))
      expect(four.status).toBe(400)
      expect(four.data.message).toMatch(/up to 3 photos/)
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      expect(await support.listTickets({ customer_id: asha.customerId })).toHaveLength(0)
    })
  },
})
