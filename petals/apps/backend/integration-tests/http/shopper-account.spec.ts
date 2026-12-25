import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { NEWSLETTER_MODULE } from "../../src/modules/newsletter"
import { PRODUCT_REQUEST_MODULE } from "../../src/modules/product-request"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any>; headers: Record<string, string> }
const fail = (error: { response: Res }) => error.response

// Download my data and delete my account (board #39, DPDP).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let channelId: string
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      channelId = channel.id
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "acct", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }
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
    // Lets the next code be sent straight away (the 30-second resend timer).
    const skipTimer = async (phone: string) => {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const [r] = await svc.listPhoneOtps({ phone })
      await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
    }

    async function signUp(phone: string, email: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      const done = await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Anjali Menon", email, adult: true, privacy_consent: true, whatsapp_updates: true }, store)
      const me = await api.get("/store/customers/me", as(done.data.token))
      return { token: done.data.token as string, customerId: me.data.customer.id as string, e164: `+91${phone}` }
    }

    it("downloads the signed-in shopper's own data, and nobody else's", async () => {
      const { token, e164 } = await signUp("9847011111", "anjali@example.com")
      await api.post("/store/customers/me/addresses", { first_name: "Anjali", last_name: "Menon", address_1: "12 MG Road", city: "Kochi", province: "KL", postal_code: "682001", country_code: "in", phone: "9847011111" }, as(token))
      await (getContainer().resolve(NEWSLETTER_MODULE) as any).createNewsletterSubscribers({ email: "anjali@example.com", sales_channel_id: channelId, unsubscribe_token_hash: "h1" })

      expect((await api.get("/store/v1/account/data", store).catch(fail)).status).toBe(401)
      const res = await api.get("/store/v1/account/data", as(token))
      expect(res.headers["content-disposition"]).toMatch(/attachment; filename="selected-by-mike-my-data-\d{4}-\d{2}-\d{2}\.json"/)
      expect(res.data.profile).toMatchObject({ first_name: "Anjali", last_name: "Menon", mobile: e164, email_unconfirmed: "anjali@example.com" })
      expect(res.data.consents.whatsapp_updates).toBe(true)
      expect(res.data.consents.privacy_consent_at).toBeTruthy()
      expect(res.data.addresses).toEqual([expect.objectContaining({ address_1: "12 MG Road", city: "Kochi" })])
      // The sign-up email was never confirmed, so it may be someone else's: their newsletter sign-up isn't shown.
      expect(res.data.newsletter).toEqual([])
      expect(res.data.product_requests).toEqual([])
      // No internal ids or token hashes in the file.
      expect(JSON.stringify(res.data)).not.toMatch(/cus_|unsubscribe_token|"h1"/)
    })

    it("refuses with orders in progress, then erases the account and keeps only invoice data on orders", async () => {
      const container = getContainer()
      const { token, customerId, e164 } = await signUp("9847022222", "meera@example.com")
      // A confirmed email (email verification, #34, sets this) links her newsletter and requests.
      await container.resolve(Modules.CUSTOMER).updateCustomers(customerId, { email: "meera@example.com" })
      // Someone else's sign-up under an email this shopper only typed in is never touched.
      await (container.resolve(NEWSLETTER_MODULE) as any).createNewsletterSubscribers({ email: "other@example.com", sales_channel_id: channelId, unsubscribe_token_hash: "h3" })
      await container.resolve(Modules.CUSTOMER).updateCustomers(customerId, { metadata: { email_unconfirmed: "other@example.com" } })
      await api.post("/store/customers/me/addresses", { first_name: "Meera", address_1: "4 Beach Road", city: "Kochi", province: "KL", postal_code: "682001", country_code: "in", phone: "9847022222" }, as(token))
      await (container.resolve(NEWSLETTER_MODULE) as any).createNewsletterSubscribers({ email: "meera@example.com", sales_channel_id: channelId, unsubscribe_token_hash: "h2" })
      const [request] = await (container.resolve(PRODUCT_REQUEST_MODULE) as any).createProductRequests([{ sales_channel_id: channelId, query: "Linen kurta", email: "meera@example.com" }])
      const orders = container.resolve(Modules.ORDER)
      const [order] = await orders.createOrders([
        {
          customer_id: customerId,
          email: "meera@example.com",
          currency_code: "inr",
          status: "pending",
          items: [{ title: "Handloom saree", quantity: 1, unit_price: 2400 }],
          shipping_address: { first_name: "Meera", address_1: "4 Beach Road", city: "Kochi", province: "KL", postal_code: "682001", country_code: "in", phone: "9847022222" },
        },
      ] as never)
      // A bag with both addresses (#80: the address rows must go with it).
      const cartModule = container.resolve(Modules.CART)
      const [bag] = await cartModule.createCarts([{ currency_code: "inr", customer_id: customerId, email: "meera@example.com", shipping_address: { first_name: "Meera", address_1: "4 Beach Road", city: "Kochi", postal_code: "682001", country_code: "in", phone: "9847022222" }, billing_address: { first_name: "Meera", address_1: "4 Beach Road", city: "Kochi", postal_code: "682001", country_code: "in" } }] as never)
      const bagAddresses = [(bag as any).shipping_address_id, (bag as any).billing_address_id].filter(Boolean)
      expect(bagAddresses).toHaveLength(2)

      // Needs a code, and the order in progress blocks it.
      await skipTimer(e164)
      const before = codes.length
      const sentRes = await api.post("/store/v1/account/delete/code", {}, as(token))
      expect(sentRes.status).toBe(202)
      if (codes.length !== before + 1) {
        const [row] = await (getContainer().resolve(SHOPPER_AUTH_MODULE) as any).listPhoneOtps({ phone: e164 })
        console.log("DEBUG no code sent", JSON.stringify(sentRes.data), JSON.stringify(row), new Date().toISOString())
      }
      expect(codes.length).toBe(before + 1)
      const blocked = await api.post("/store/v1/account/delete", { code: codes.at(-1) }, as(token)).catch(fail)
      expect(blocked.status).toBe(400)
      expect(blocked.data.message).toContain("orders in progress")

      await orders.updateOrders([{ id: order.id, status: "completed" }] as never)
      await skipTimer(e164)
      const before2 = codes.length
      await api.post("/store/v1/account/delete/code", {}, as(token))
      expect(codes.length).toBe(before2 + 1)
      const sent = codes.at(-1)!
      // A wrong code changes nothing.
      expect((await api.post("/store/v1/account/delete", { code: sent === "000000" ? "111111" : "000000" }, as(token)).catch(fail)).status).toBe(400)
      expect((await api.get("/store/customers/me", as(token))).status).toBe(200)

      const done = await api.post("/store/v1/account/delete", { code: sent }, as(token))
      expect(done.data).toEqual({ deleted: true })

      // Gone for good (not soft-deleted), with its sign-in, addresses, code state and sign-ups.
      const customers = container.resolve(Modules.CUSTOMER)
      expect(await customers.listCustomers({ id: customerId }, { withDeleted: true })).toHaveLength(0)
      expect(await customers.listCustomerAddresses({ customer_id: customerId }, { withDeleted: true })).toHaveLength(0)
      expect(await cartModule.listCarts({ id: bag.id }, { withDeleted: true })).toHaveLength(0)
      expect(await cartModule.listAddresses({ id: bagAddresses } as never, { withDeleted: true } as never)).toHaveLength(0)
      expect(await container.resolve(Modules.AUTH).listProviderIdentities({ entity_id: e164 })).toHaveLength(0)
      expect(await (container.resolve(SHOPPER_AUTH_MODULE) as any).listPhoneOtps({ phone: e164 })).toHaveLength(0)
      expect(await (container.resolve(NEWSLETTER_MODULE) as any).listNewsletterSubscribers({ email: "meera@example.com" })).toHaveLength(0)
      expect(await (container.resolve(NEWSLETTER_MODULE) as any).listNewsletterSubscribers({ email: "other@example.com" })).toHaveLength(1)
      const [req] = await (container.resolve(PRODUCT_REQUEST_MODULE) as any).listProductRequests({ id: request.id })
      expect(req).toMatchObject({ query: "Linen kurta", email: null })
      const notes = await container.resolve(Modules.NOTIFICATION).listNotifications({ to: [e164, "meera@example.com"] })
      expect(notes).toHaveLength(0)

      // The order stays for GST, unlinked, without email or phone.
      const [kept] = await orders.listOrders({ id: order.id }, { relations: ["items", "shipping_address"] })
      expect(kept).toMatchObject({ customer_id: null, email: null })
      expect((kept as any).shipping_address).toMatchObject({ first_name: "Meera", address_1: "4 Beach Road", phone: null })
      expect((kept as any).items).toHaveLength(1)

      // The old token is refused (its login is gone, #166), and the number can sign up again as new.
      expect((await api.get("/store/customers/me", as(token)).catch(fail)).status).toBe(401)
      expect((await api.get("/store/v1/account/data", as(token)).catch(fail)).status).toBe(401)
      await api.post("/store/v1/auth/otp/send", { phone: "9847022222" }, store)
      const again = await api.post("/store/v1/auth/otp/verify", { phone: "9847022222", code: codes.at(-1) }, store)
      expect(again.data.signup_ticket).toBeTruthy()
    })
  },
})
