import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SELLER_MODULE } from "../../src/modules/seller"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { STARTING_MONEY_RULES } from "../../src/lib/money-rules"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/admin/v1/money-rules"

// Coupons: who pays, how much at most, and the smallest bag (#266).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let admin: Who
    let kochi: Who
    let who: Who

    const publish = (discounts: Row, extra: Row = {}, w: Who = admin) =>
      api.post(url, { rules: { ...STARTING_MONEY_RULES, discounts: { platform_share_percent: 100, max_percent: 10, influencer_min_cart_value: 999, ...discounts } }, ...extra }, w).catch(fail)
    const coupon = (code: string, value: number, method: Row = {}) =>
      api.post("/admin/promotions", { code, type: "standard", status: "active", application_method: { type: "percentage", target_type: "order", allocation: "across", value, currency_code: "inr", ...method } }, admin).catch(fail)
    const money = (id: string, body: Row, w: Who = admin) => api.post(`/admin/v1/promotions/${id}/money`, { platform_share_percent: null, influencer: false, min_cart_value: null, ...body }, w).catch(fail)
    const bag = async (...lines: string[]) => {
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, who)
      for (const l of lines) await api.post(`/store/carts/${data.cart.id}/line-items`, { variant_id: shop.variants[l], quantity: 1 }, who)
      return data.cart.id as string
    }
    const apply = (cartId: string, ...codes: string[]) => api.post(`/store/carts/${cartId}/promotions`, { promo_codes: codes }, who).catch(fail)
    const earnings = async (orderId: string) => (await api.get(`/seller/v1/orders/${orderId}`, kochi)).data.earnings
    const termsOf = async (orderId: string) => (await (getContainer().resolve(ORDER_GROUP_MODULE) as any).listOrderTerms({ order_id: orderId }))[0]
    const order = async (lines: string[], codes: string[] = []) => {
      const placed = await placeOrder(api, getContainer(), shop, lines, who, "online", codes)
      return placed.group.allocations[0].order_id
    }

    beforeEach(async () => {
      const container = getContainer()
      stubRazorpay()
      shop = await setUpShop(container, [["kochi", "Saree", 1000], ["kochi", "Scarf", 400]])
      admin = await adminHeaders(container)
      const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email: "anu@kochi.test", phone: "9847012345", seller_id: shop.sellers.kochi, status: "active", email_verified_at: new Date(), role: "owner" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "anu@kochi.test" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      kochi = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      who = await shopper(api, shop.store, codes)("9811111111")
    })
    afterEach(() => jest.restoreAllMocks())

    it("pays the seller the same with a coupon we pay for, less with one they pay for, and keeps the split on the order", async () => {
      const plain = await earnings(await order(["Saree"]))
      expect(plain).toMatchObject({ sale_price: 1000, platform_discount: 0 })

      const { data } = await coupon("WELCOME10", 10)
      const ours = await order(["Saree"], ["WELCOME10"])
      expect(await earnings(ours)).toEqual({ ...plain, platform_discount: 100 })
      const terms = await termsOf(ours)
      expect(terms).toMatchObject({ money_rule: "demo-2026-12", platform_discount: 100, seller_discount: 0, money_rules: { discounts: { max_percent: 10 } } })
      expect(terms.discount_lines).toEqual([expect.objectContaining({ platform: 100, seller: 0 })])

      // The seller pays for it from now on: they sold it for ₹900.
      expect((await money(data.promotion.id, { platform_share_percent: 0 })).status).toBe(200)
      const theirs = await order(["Saree"], ["WELCOME10"])
      expect(await earnings(theirs)).toMatchObject({ sale_price: 900, platform_discount: 0 })
      expect(await termsOf(theirs)).toMatchObject({ platform_discount: 0, seller_discount: 100 })

      // Split in half, by the rules this time.
      await money(data.promotion.id, {})
      expect((await publish({ platform_share_percent: 50 })).status).toBe(201)
      const half = await order(["Saree"], ["WELCOME10"])
      expect(await earnings(half)).toMatchObject({ sale_price: 950, platform_discount: 50 })

      // Orders placed before keep their own split.
      expect(await earnings(ours)).toEqual({ ...plain, platform_discount: 100 })
      expect(await earnings(theirs)).toMatchObject({ sale_price: 900 })
    })

    it("refuses coupons above what we pay for, and lets the limit change", async () => {
      const refused = await coupon("BIG20", 20)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toContain("10% of the item value")
      expect((await api.get("/admin/promotions?code=BIG20", admin)).data.count).toBe(0)

      await coupon("TEN", 10)
      await coupon("FIVE", 5)
      await coupon("FLAT200", 200, { type: "fixed" })
      const cart = await bag("Saree")
      expect((await apply(cart, "TEN")).status).toBe(200)
      const both = await apply(cart, "FIVE")
      expect(both.status).toBe(400)
      expect(both.data.message).toBe("Together these coupons are above the discount limit for this bag. Remove one of them.")
      const flat = await apply(await bag("Saree"), "FLAT200")
      expect(flat).toMatchObject({ status: 400, data: { message: "Coupon FLAT200 is above the discount limit for this bag, so it can't be used." } })

      // Raised to 20%: both work. A coupon can't pass the new limit either.
      await publish({ max_percent: 20 })
      expect((await apply(await bag("Saree"), "FLAT200")).status).toBe(200)
      const { data } = await coupon("BIG20", 20)
      const id = data.promotion.id
      const placed = await order(["Saree"], ["BIG20"])
      // Lowered again: the placed order keeps its discount, and new bags are refused.
      await publish({ max_percent: 5 })
      expect(await earnings(placed)).toMatchObject({ sale_price: 1000, platform_discount: 200 })
      expect((await apply(await bag("Saree"), "BIG20")).status).toBe(400)
      // Unless the seller pays enough of it.
      expect((await money(id, { platform_share_percent: 30 })).status).toBe(400)
      expect((await money(id, { platform_share_percent: 25 })).status).toBe(200)
      expect((await api.get(`/admin/v1/promotions/${id}/money`, admin)).data.money.platform_share_percent).toBe(25)
      expect((await apply(await bag("Saree"), "BIG20")).status).toBe(200)
    })

    it("needs a big enough bag for an influencer code, when it goes on and again before paying", async () => {
      const { data } = await coupon("PRIYA10", 10)
      await money(data.promotion.id, { influencer: true })
      const small = await apply(await bag("Scarf"), "PRIYA10")
      expect(small).toMatchObject({ status: 400, data: { message: "Coupon PRIYA10 needs a bag of at least ₹999, not counting delivery." } })

      // ₹1,400 is enough, counted before the coupon; without the saree it no longer is.
      const cart = await bag("Saree", "Scarf")
      const applied = await apply(cart, "PRIYA10")
      expect(applied.status).toBe(200)
      const saree = applied.data.cart.items.find((i: Row) => i.variant_id === shop.variants.Saree)
      expect((await api.delete(`/store/carts/${cart}/line-items/${saree.id}`, who)).status).toBe(200)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cart }, who)
      const pay = () => api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, who).catch(fail)
      expect(await pay()).toMatchObject({ status: 400, data: { message: "Coupon PRIYA10 needs a bag of at least ₹999, not counting delivery. Add more or remove the coupon." } })
      const cod = await api.post(`/store/v1/carts/${cart}/payment-method`, { method: "cod" }, who).catch(fail)
      expect(cod.status).toBe(400)
      expect(cod.data.message).toContain("PRIYA10")

      // This code's own minimum wins over the rules.
      await money(data.promotion.id, { influencer: true, min_cart_value: 300 })
      expect((await pay()).status).toBe(200)
      expect((await apply(await bag("Scarf"), "PRIYA10")).status).toBe(200)
    })

    it("checks the smallest bag before paying for a code that only takes money off delivery", async () => {
      const { data } = await coupon("SHIPFREE", 100, { target_type: "shipping_methods" })
      await money(data.promotion.id, { influencer: true })
      const cart = await bag("Saree", "Scarf")
      await api.post(`/store/carts/${cart}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cart}`, who)
      const chooseDelivery = () => api.post(`/store/carts/${cart}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      await chooseDelivery()
      const applied = await apply(cart, "SHIPFREE")
      expect(applied.status).toBe(200)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cart }, who)
      const pay = () => api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, who).catch(fail)
      expect((await pay()).status).toBe(200)
      const saree = applied.data.cart.items.find((i: Row) => i.variant_id === shop.variants.Saree)
      await api.delete(`/store/carts/${cart}/line-items/${saree.id}`, who)
      await chooseDelivery()
      expect(await pay()).toMatchObject({ status: 400, data: { message: "Coupon SHIPFREE needs a bag of at least ₹999, not counting delivery. Add more or remove the coupon." } })
    })

    it("keeps every version, plans ahead, and is for admins only", async () => {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
      expect((await api.get(url, admin)).data).toMatchObject({ current: { version: "demo-2026-12", effective_from: null }, count: 0 })
      const planned = await publish({ max_percent: 8 }, { effective_from: day(5), note: "After the sale" })
      expect(planned.status).toBe(201)
      expect((await api.get(url, admin)).data).toMatchObject({ current: { version: "demo-2026-12" }, versions: [{ note: "After the sale" }] })
      expect((await publish({}, { effective_from: day(-1) })).status).toBe(400)
      expect((await publish({})).status).toBe(400)
      expect((await api.delete(`${url}/${planned.data.version.id}`, admin)).status).toBe(200)
      const live = await publish({ max_percent: 7 })
      expect((await api.delete(`${url}/${live.data.version.id}`, admin).catch(fail)).status).toBe(400)
      expect((await api.delete(`${url}/monv_none`, admin).catch(fail)).status).toBe(404)
      for (const bad of [{ max_percent: 101 }, { max_percent: "10" }, { surprise: 1 }]) expect((await publish(bad)).status).toBe(400)
      const { data } = await coupon("SEVEN", 7)
      for (const w of [who, kochi, { headers: {} }]) {
        expect((await publish({}, {}, w)).status).toBe(401)
        expect((await api.get(url, w).catch(fail)).status).toBe(401)
        expect((await money(data.promotion.id, { platform_share_percent: 0 }, w)).status).toBe(401)
      }
      expect((await money(data.promotion.id, { platform_share_percent: 200 })).status).toBe(400)
      expect((await money("promo_none", {})).status).toBe(404)
    })
  },
})
