import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { isoDate, todayInIndia } from "../../src/lib/delivery/dates"
import { dispatchBy, dispatchCalendar, type DispatchSettingsType } from "../../src/lib/dispatch"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SELLER_MODULE } from "../../src/modules/seller"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const plusDays = (n: number) => isoDate(new Date(todayInIndia().getTime() + n * 86_400_000))

// Dispatch deadlines, platform holidays and vacation mode (#116).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let owner: Who
    let staff: Who
    let other: Who
    const url = "/seller/v1/settings/dispatch"
    const settings: DispatchSettingsType = { working_days: [1, 2, 3, 4, 5], cut_off: "12:00", packing_days: 1, holidays: [] }

    beforeEach(async () => {
      const container = getContainer()
      stubRazorpay()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      codes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const sellers = container.resolve(SELLER_MODULE) as any
      const signIn = async (seller_id: string, email: string, role: "owner" | "staff"): Promise<Who> => {
        const user = await sellers.createSellerUsers({ email, seller_id, role, status: "active", email_verified_at: new Date() })
        const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
        return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
      }
      owner = await signIn(shop.sellers.kochi, "owner@kochi.test", "owner")
      staff = await signIn(shop.sellers.kochi, "staff@kochi.test", "staff")
      other = await signIn(shop.sellers.blr, "owner@blr.test", "owner")
    })
    afterEach(() => jest.restoreAllMocks())

    it("saves a seller's own settings, owner only, and freezes the deadline on each order", async () => {
      const admin = await adminHeaders(getContainer())
      const brands = getContainer().resolve(BRAND_CONFIG_MODULE) as any
      const [brand] = await brands.listBrandConfigs({ handle: "selected-by-mike" })
      const holiday = { date: plusDays(1), name: "Platform day off" }
      expect((await api.post(`/admin/v1/brand-configs/${brand.id}`, { dispatch_rules: { holidays: [{ date: "2026-02-30", name: "x" }] } }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/brand-configs/${brand.id}`, { dispatch_rules: { holidays: [holiday] } }, admin)).status).toBe(200)

      const before = (await api.get(url, owner)).data
      expect(before).toMatchObject({ dispatch: { saved: false, cut_off: "14:00", packing_days: null, vacation: null }, default_days: 3, platform_holidays: [holiday], can_edit: true })

      expect((await api.post(url, { ...settings, vacation: null }, staff).catch(fail)).status).toBe(403)
      expect((await api.post(url, { ...settings, vacation: null }).catch(fail)).status).toBe(401)
      expect((await api.post(url, { ...settings, working_days: [], vacation: null }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(url, { ...settings, vacation: null, seller_id: shop.sellers.blr }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(url, { ...settings, vacation: null }, owner)).data.dispatch).toMatchObject({ saved: true, ...settings })
      expect((await api.get(url, staff)).data).toMatchObject({ dispatch: { saved: true }, can_edit: false })
      expect((await api.get(url, other)).data.dispatch.saved).toBe(false)

      const asha = await shopper(api, shop.store, codes)("9811111111")
      const { group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      const terms: Row[] = await groups.listOrderTerms({ order_group_id: group.id })
      const rules = { holidays: [holiday] }
      for (const t of terms) {
        const own = t.seller_id === shop.sellers.kochi
        const expected = dispatchBy(new Date(t.placed_at), own ? 1 : 3, dispatchCalendar(own ? settings : null, rules))
        expect(new Date(t.dispatch_by).toISOString()).toBe(expected.toISOString())
        expect(t.arrives_from > isoDate(todayInIndia(expected))).toBe(true)
      }

      // Later changes never move the deadline of an order already placed.
      await api.post(url, { ...settings, packing_days: 2, vacation: null }, owner)
      const after: Row[] = await groups.listOrderTerms({ order_group_id: group.id })
      for (const t of after) expect(t.dispatch_by).toEqual(terms.find((x) => x.id === t.id)!.dispatch_by)
    })

    it("hides a seller's products on vacation and stops new orders, then brings them back", async () => {
      const container = getContainer()
      const listed = async () => (await api.get("/store/v1/products", shop.store)).data.products.map((p: Row) => p.title).sort()
      expect(await listed()).toEqual(["Mundu", "Saree"])

      // A bag ready to pay before the vacation starts
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, shop.store)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: shop.variants.Mundu, quantity: 1 }, shop.store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, shop.store)

      const back = plusDays(5)
      // Planned vacations change nothing yet
      await api.post(url, { ...settings, vacation: { from: plusDays(1), until: back } }, owner)
      expect(await listed()).toEqual(["Mundu", "Saree"])

      await api.post(url, { ...settings, vacation: { from: plusDays(0), until: back } }, owner)
      expect(await listed()).toEqual(["Saree"])
      expect((await api.get(`/store/v1/products/${shop.productIds.Mundu}/curation`, shop.store)).data.seller.away_until).toBe(back)
      expect((await api.get(`/store/v1/products/${shop.productIds.Mundu}/delivery?pincode=560034`, shop.store)).data).toEqual({ pincode: "560034", deliverable: false, reason: "seller_away", back_on: back })
      const add = await api.post(`/store/carts/${cartId}/line-items`, { variant_id: shop.variants.Mundu, quantity: 1 }, shop.store).catch(fail)
      expect(add.status).toBe(400)
      expect(add.data.message).toContain("This seller is away")
      expect((await api.post("/store/carts", { region_id: shop.regionId, items: [{ variant_id: shop.variants.Mundu, quantity: 1 }] }, shop.store).catch(fail)).status).toBe(400)
      const quote = (await api.get(`/store/v1/carts/${cartId}/delivery?pincode=560034`, shop.store)).data.delivery
      expect(quote).toMatchObject({ deliverable: false, reason: "seller_away", total: 0, packages: [{ reason: "seller_away", back_on: back }] })
      const pay = await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, shop.store).catch(fail)
      expect(pay.status).toBe(400)
      expect(pay.data.message).toContain("isn't taking orders right now")

      // Back on the return date without anyone doing anything (the dates have simply passed)
      await (container.resolve(SELLER_MODULE) as any).updateSellers({ id: shop.sellers.kochi, vacation_from: plusDays(-3), vacation_until: plusDays(0) })
      expect(await listed()).toEqual(["Mundu", "Saree"])
      expect((await api.get(url, owner)).data.dispatch.vacation).toBeNull()
    })
  },
})
