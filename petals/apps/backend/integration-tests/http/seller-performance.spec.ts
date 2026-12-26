import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { checkSellerHealth } from "../../src/lib/seller-health"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { SELLER_MODULE } from "../../src/modules/seller"
import { SELLER_HEALTH_MODULE } from "../../src/modules/seller-health"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Seller performance: daily numbers, warning → restricted → paused, appeals and targets (#129).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let sent: Row[]
    let owner: Who
    let staff: Who
    let other: Who
    let admin: Who
    const rules = { targets: { order_defect_rate: 1, replies_in_time: 90, late_dispatch: 2, seller_cancellations: 2, valid_tracking: 95 }, min_orders: 1, restrict_after_days: 7, pause_after_days: 14 }
    const performance = async (who = owner) => (await api.get("/seller/v1/performance", who)).data.performance as Row
    const metric = (p: Row, key: string) => p.metrics.find((m: Row) => m.key === key)
    const sql = (q: string, b: unknown[] = []) => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(q, b as never)
    const status = async () => (await (getContainer().resolve(SELLER_MODULE) as any).retrieveSeller(shop.sellers.kochi)).status
    const age = (days: number) => sql(`update seller_action set starts_at = starts_at - make_interval(days => ?) where ended_at is null`, [days])
    const listed = async () => (await api.get("/store/v1/products", shop.store)).data.products.map((p: Row) => p.title).sort()

    beforeEach(async () => {
      const container = getContainer()
      stubRazorpay()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      codes = []
      sent = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        else sent.push(n)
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
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    it("counts each number from real orders, for the right seller only", async () => {
      const container = getContainer()
      const asha = await shopper(api, shop.store, codes)("9811111111")
      const place = async () => (await placeOrder(api, container, shop, ["Mundu"], asha)).group.allocations[0].order_id
      const [good, bad, cancelled] = [await place(), await place(), await place()]
      await deliver(container, good)
      await deliver(container, bad)
      // Both due yesterday; one left two days ago, the other after its deadline.
      await sql(`update order_terms set dispatch_by = now() - interval '1 day' where order_id = any(?)`, [[good, bad]])
      await sql(`update fulfillment set shipped_at = now() - interval '2 days' where id = (select fulfillment_id from order_fulfillment where order_id = ?)`, [good])
      expect((await api.post(`/seller/v1/orders/${cancelled}/decline`, { reason: "out_of_stock" }, owner).catch(fail)).status).toBe(200)
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const ret = (order_id: string, reason: string, status: string, more: Row = {}) =>
        care.createReturnRequests({ order_id, order_group_id: "ogrp_x", seller_id: shop.sellers.kochi, status, refund_method: "original", risk_level: "low", items: [{ line_item_id: "ordli_x", quantity: 1, reason, amount: 1500 }], ...more })
      const soon = new Date(Date.now() + 3_600_000)
      await ret(bad, "damaged", "approved", { reply_by: soon, seller_decided_at: new Date(), seller_decision: "approved" })
      await ret(good, "too_small", "refunded")
      await ret(good, "wrong_item", "team_review", { reply_by: new Date(Date.now() - 1000) })

      const p = await performance()
      expect(metric(p, "order_defect_rate")).toMatchObject({ count: 1, total: 2, rate: 50, state: "too_few" })
      expect(metric(p, "late_dispatch")).toMatchObject({ count: 1, total: 2 })
      expect(metric(p, "seller_cancellations")).toMatchObject({ count: 1, total: 3, rate: 33.3 })
      expect(metric(p, "replies_in_time")).toMatchObject({ count: 1, total: 2 })
      expect(p.health).toBe("good")
      expect((await performance(other)).metrics.every((m: Row) => m.total === 0)).toBe(true)

      // The daily check saves the numbers once per day.
      await checkSellerHealth(container)
      await checkSellerHealth(container)
      expect(await (container.resolve(SELLER_HEALTH_MODULE) as any).listSellerMetrics({ seller_id: shop.sellers.kochi })).toHaveLength(1)
      expect((await api.get("/seller/v1/dashboard", owner)).data.dashboard.standards).toHaveLength(5)
    })

    it("warns, restricts, then pauses, telling the seller why each time; an accepted appeal reopens the shop", async () => {
      const container = getContainer()
      expect((await api.get("/admin/v1/seller-standards", admin)).data.rules.min_orders).toBe(10)
      expect((await api.post("/admin/v1/seller-standards", { ...rules, targets: { ...rules.targets, late_dispatch: 101 } }, admin).catch(fail)).status).toBe(400)
      expect((await api.post("/admin/v1/seller-standards", rules, owner).catch(fail)).status).toBe(401)
      expect((await api.post("/admin/v1/seller-standards", rules, admin)).data.rules).toEqual(rules)

      const asha = await shopper(api, shop.store, codes)("9811111111")
      const { group } = await placeOrder(api, container, shop, ["Mundu"], asha)
      await sql(`update order_terms set dispatch_by = now() - interval '1 day' where order_id = ?`, [group.allocations[0].order_id])

      expect(await checkSellerHealth(container)).toMatchObject({ sellers: 2, started: 1, failed: 0 })
      let p = await performance()
      expect(p).toMatchObject({ health: "warning", active: { level: "warning", reason: expect.stringContaining("Late dispatch is 100%"), can_appeal: true }, history: [] })
      expect(await status()).toBe("approved")
      expect((await checkSellerHealth(container)).started).toBe(0)

      await age(8)
      await checkSellerHealth(container)
      expect(await status()).toBe("restricted")
      expect((await performance()).history).toHaveLength(1)
      const blocked = await api.post("/seller/v1/products", { title: "New", category_id: "pcat_x", options: [{ title: "Size", values: ["S"] }], variants: [{ title: "S", options: { Size: "S" }, price: 100, quantity: 0 }] }, owner).catch(fail)
      expect([blocked.status, blocked.data.message]).toEqual([400, expect.stringContaining("can't add new products")])
      expect(await listed()).toEqual(["Mundu", "Saree"])

      await age(15)
      await checkSellerHealth(container)
      expect(await status()).toBe("paused")
      expect(await listed()).toEqual(["Saree"])
      const cart = (await api.post("/store/carts", { region_id: shop.regionId }, asha)).data.cart
      expect((await api.post(`/store/carts/${cart.id}/line-items`, { variant_id: shop.variants.Mundu, quantity: 1 }, asha).catch(fail)).data.message).toBe("This seller isn't taking orders right now.")

      p = await performance()
      const text = "Our packer was ill. We now have two people packing every day."
      const appeal = { action_id: p.active.id, text }
      expect((await api.post("/seller/v1/performance/appeal", appeal, staff).catch(fail)).status).toBe(403)
      expect((await api.post("/seller/v1/performance/appeal", appeal, other).catch(fail)).status).toBe(404)
      expect((await api.post("/seller/v1/performance/appeal", { ...appeal, text: "pls" }, owner).catch(fail)).status).toBe(400)
      expect((await api.post("/seller/v1/performance/appeal", appeal, owner)).data.performance.active).toMatchObject({ can_appeal: false, appeal: { status: "open", text } })
      expect((await api.post("/seller/v1/performance/appeal", appeal, owner).catch(fail)).status).toBe(400)

      const waiting = (await api.get("/admin/v1/seller-health?view=appeals", admin)).data
      expect(waiting).toMatchObject({ count: 1, sellers: [{ id: shop.sellers.kochi, status: "paused", active: { appeal_status: "open" }, slipped: [{ key: "late_dispatch" }] }] })
      expect((await api.post(`/admin/v1/seller-health/appeals/${p.active.id}`, { decision: "accept", note: "Good plan, welcome back." }, admin)).status).toBe(200)
      expect(await status()).toBe("approved")
      expect(await listed()).toEqual(["Mundu", "Saree"])
      p = await performance()
      expect(p.active).toBeNull()
      expect(p.history[0]).toMatchObject({ level: "paused", ended_reason: "Good plan, welcome back.", appeal: { status: "accepted" } })
      expect(JSON.stringify(p)).not.toContain("user_")
      // Old late orders are still in the numbers, but our team's decision stands.
      expect((await checkSellerHealth(container)).started).toBe(0)
      for (let i = 0; i < 40 && sent.filter((n) => n.template === "seller-health-action").length < 4; i++) await new Promise((r) => setTimeout(r, 100))
      expect(sent.filter((n) => n.template === "seller-health-action" && n.to === "owner@kochi.test").map((n) => n.data.kind)).toEqual(["warning", "restricted", "paused", "lifted"])
    })

    it("lets our team act by hand with a reason, and the daily check leaves that alone", async () => {
      const url = `/admin/v1/sellers/${shop.sellers.kochi}/health`
      expect((await api.post(`${url}/actions`, { level: "restricted" }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`${url}/actions`, { level: "lifted", reason: "Nothing there" }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`${url}/actions`, { level: "restricted", reason: "Copies found in two orders." }, admin)).status).toBe(200)
      expect((await checkSellerHealth(getContainer())).ended).toBe(0)
      const p = await performance()
      expect(p.active).toMatchObject({ level: "restricted", reason: "Copies found in two orders." })
      await api.post("/seller/v1/performance/appeal", { action_id: p.active.id, text: "These were genuine, please see the invoices." }, owner)
      expect((await api.post(`/admin/v1/seller-health/appeals/${p.active.id}`, { decision: "reject", note: "The brand confirmed they are copies." }, admin)).status).toBe(200)
      expect((await performance()).active).toMatchObject({ level: "restricted", can_appeal: false, appeal: { status: "rejected", note: "The brand confirmed they are copies." } })

      await api.post(`${url}/actions`, { level: "suspended", reason: "Selling copies." }, admin)
      expect((await api.get("/seller/v1/performance", owner).catch(fail)).status).toBe(403)
      expect(await listed()).toEqual(["Saree"])
      expect((await api.get(url, admin)).data).toMatchObject({ seller: { status: "suspended" }, performance: { active: { level: "suspended" }, history: [{ level: "restricted" }] } })
      await api.post(`${url}/actions`, { level: "lifted", reason: "Mistake on our side." }, admin)
      expect(await status()).toBe("approved")
    })
  },
})
