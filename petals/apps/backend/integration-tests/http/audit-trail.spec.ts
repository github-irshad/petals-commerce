import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import auditCatchUp from "../../src/jobs/audit-catch-up"
import { syncAllPrices } from "../../src/lib/audit/record"
import { AUDIT_LOG_MODULE } from "../../src/modules/audit-log"
import type AuditLogModuleService from "../../src/modules/audit-log/service"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Audit trail (#49): admin actions, price changes and refunds.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(getContainer())
    })
    afterEach(() => jest.restoreAllMocks())

    const events = async (query: string) => (await api.get(`/admin/v1/audit-events?limit=50&${query}`, admin)).data.events as Row[]
    // Subscribers run after the answer.
    async function until(query: string, ok: (rows: Row[]) => boolean) {
      let rows: Row[] = []
      for (let i = 0; i < 40; i++) {
        rows = await events(query)
        if (ok(rows)) return rows
        await new Promise((r) => setTimeout(r, 100))
      }
      return rows
    }
    const variant = async (title: string) => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["id", "variants.id"], filters: { title } })
      return { product: data[0].id as string, id: (data[0] as Row).variants[0].id as string }
    }

    it("logs an admin action with who and what, without the text sent, and not a refused one", async () => {
      const { product } = await variant("Saree")
      await api.post(`/admin/products/${product}`, { subtitle: "Call 9811111111" }, admin)
      expect((await api.post(`/admin/products/${product}`, { nonsense: 1 }, admin).catch(fail)).status).toBe(400)
      const rows = await until(`kind=admin_action&id=${product}`, (r) => r.length > 0)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ actor_type: "admin", action: "admin.products", entity_type: "products", entity_id: product, after: { request: `POST /admin/products/${product}`, fields: ["subtitle"] } })
      expect(rows[0].actor_id).toBeTruthy()
      expect(rows[0].ip).toBeTruthy()
      expect(JSON.stringify(rows)).not.toContain("9811111111")
    })

    it("says what a settings change was before and after, and names the item (EC-340)", async () => {
      const [category] = await getContainer().resolve(Modules.PRODUCT).createProductCategories([{ name: "Test shawls", is_active: true }])
      for (const shown of [false, true]) await api.post(`/admin/v1/shop-categories/${category.id}`, { shown }, admin)
      const rows = await until(`id=${category.id}`, (r) => r.length > 1)
      expect(rows.map((r) => [r.entity_name, r.before.changed, r.after.changed])).toEqual([
        ["Test shawls", { shown: false }, { shown: true }],
        ["Test shawls", { shown: true }, { shown: false }],
      ])

      const brand = (await api.get("/admin/v1/brand-configs", admin)).data.brand_configs[0] as Row
      await api.post(`/admin/v1/brand-configs/${brand.id}`, { return_window_days: brand.return_window_days + 1, support_phone: "9811111111" }, admin)
      const [saved] = await until(`id=${brand.id}`, (r) => r.length > 0)
      expect(saved).toMatchObject({ entity_name: brand.name, before: { changed: { return_window_days: brand.return_window_days } }, after: { changed: { return_window_days: brand.return_window_days + 1 } } })
      expect(JSON.stringify(saved)).not.toContain("9811111111")

      const [seller] = (await api.get("/admin/v1/sellers", admin)).data.sellers as Row[]
      await api.post(`/admin/v1/sellers/${seller.id}/cod`, { cod_allowed: false }, admin)
      const [cod] = await until(`id=${seller.id}`, (r) => r.length > 0)
      expect(cod).toMatchObject({ entity_name: seller.display_name, before: { changed: { cod_allowed: true } }, after: { changed: { cod_allowed: false } } })

      const { product } = await variant("Saree")
      await api.post(`/admin/v1/products/${product}/curation`, { is_mikes_pick: true, why_picked: "Soft" }, admin)
      const [pick] = await until(`id=${product}`, (r) => r.length > 0)
      expect(pick).toMatchObject({ entity_name: "Saree", before: { changed: { is_mikes_pick: false } }, after: { changed: { is_mikes_pick: true } } })
    })

    it("names an order by the number shoppers see", async () => {
      const asha = await signUp("9811111111")
      const { group } = await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      const order = (group.allocations[0] as Row).order_id as string
      await api.post(`/admin/orders/${order}`, { metadata: { note: "x" } }, admin)
      const [row] = await until(`id=${order}`, (r) => r.length > 0)
      expect(row.entity_name).toMatch(/^SBM-\d+$/)
    })

    it("logs a price change with the old and new price and who made it, once", async () => {
      const { product, id } = await variant("Saree")
      const audit: AuditLogModuleService = getContainer().resolve(AUDIT_LOG_MODULE)
      // The first price of a product is remembered, not logged.
      for (let i = 0; i < 40 && !(await audit.listAuditPrices({})).length; i++) await new Promise((r) => setTimeout(r, 100))
      await syncAllPrices(getContainer(), { grace: 0 })
      expect(await events(`kind=price&id=${id}`)).toHaveLength(0)

      await api.post(`/admin/products/${product}/variants/${id}`, { prices: [{ currency_code: "inr", amount: 1800 }] }, admin)
      const rows = await until(`kind=price&id=${id}`, (r) => r.length > 0)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ actor_type: "admin", action: "price.changed", entity_type: "variant", before: { amount: 2000, currency_code: "inr" }, after: { amount: 1800, currency_code: "inr" } })
      expect(rows[0].actor_id).toBeTruthy()

      // Two changes at once: each logged as its own step.
      for (const amount of [1750, 1800]) await api.post(`/admin/products/${product}/variants/${id}`, { prices: [{ currency_code: "inr", amount }] }, admin)
      const steps = await until(`kind=price&id=${id}`, (r) => r.length >= 3)
      expect(steps.map((r) => [r.before.amount, r.after.amount])).toEqual([[1750, 1800], [1800, 1750], [2000, 1800]])

      // A change that sent no event is found by the daily run, as "system".
      const bus = getContainer().resolve(Modules.EVENT_BUS)
      const quiet = jest.spyOn(bus, "emit").mockResolvedValue(undefined as never)
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "variant", fields: ["price_set.id"], filters: { id } })
      await getContainer().resolve(Modules.PRICING).updatePriceSets((data[0] as Row).price_set.id, { prices: [{ currency_code: "inr", amount: 1700 }] })
      quiet.mockRestore()
      // Just changed: its event may still be on the way.
      expect(await syncAllPrices(getContainer())).toBe(0)
      expect(await syncAllPrices(getContainer(), { grace: 0 })).toBe(1)
      expect(await syncAllPrices(getContainer(), { grace: 0 })).toBe(0)
      const after = await events(`kind=price&id=${id}`)
      expect(after).toHaveLength(4)
      expect(after[0]).toMatchObject({ actor_type: "system", actor_id: null, before: { amount: 1800 }, after: { amount: 1700 } })
    })

    it("keeps each person's change apart when events arrive late", async () => {
      const audit: AuditLogModuleService = getContainer().resolve(AUDIT_LOG_MODULE)
      const at = (ms: number) => new Date(Date.UTC(2026, 11, 26) + ms)
      const step = (who: string, amount: number, ms: number) =>
        audit.recordPrices("pset_late", { prices: [{ price_id: `price_${amount}`, slot: "inr", value: { amount, currency_code: "inr" } }], taken_at: at(ms) }, { actor_type: "admin", actor_id: who, entity_type: "price_set", entity_id: "pset_late", occurred_at: at(ms) }, { request: `req_${who}`, own: [`price_${amount}`] })
      await step("user_0", 100, 0)
      await step("user_b", 300, 2)
      await step("user_a", 200, 1)
      await step("user_a", 200, 1)
      const rows = await events("id=pset_late")
      expect(rows.map((r) => [r.actor_id, r.before?.amount ?? null, r.after.amount])).toEqual([["user_b", 100, 300], ["user_a", null, 200]])
      // What is remembered stays the latest price.
      expect((await audit.listAuditPrices({ price_set_id: "pset_late" }))[0].value).toMatchObject({ amount: 300 })
    })

    it("copes with many prices changing at once", async () => {
      const audit: AuditLogModuleService = getContainer().resolve(AUDIT_LOG_MODULE)
      const sets = await getContainer().resolve(Modules.PRICING).createPriceSets(Array.from({ length: 60 }, (_, i) => ({ prices: [{ currency_code: "inr", amount: 100 + i }] })))
      const ids = sets.map((s) => s.id)
      let seen = 0
      for (let i = 0; i < 100 && seen < 60; i++) {
        await new Promise((r) => setTimeout(r, 100))
        seen = (await audit.listAuditPrices({ price_set_id: ids }, { take: 100 })).length
      }
      expect(seen).toBe(60)
    })

    it("logs a refund once, with the shopper who cancelled", async () => {
      const asha = await signUp("9811111111")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const pkg = group.allocations[0] as Row
      await api.post(`/store/v1/orders/${orderId}/packages/${pkg.order_id}/cancel`, { reason: "changed_mind" }, asha)
      expect(rzp.refunds).toHaveLength(1)
      const rows = await until("kind=refund", (r) => r.length > 0)
      await auditCatchUp(getContainer())
      expect(await events("kind=refund")).toHaveLength(1)
      expect(rows[0]).toMatchObject({ actor_type: "customer", action: "refund.made", after: { amount: rzp.refunds[0] / 100, currency_code: "inr" } })
      expect(rows[0].after.for).toMatch(/^cancellation /)
      // Nothing about the shopper beyond their id.
      expect(rows[0]).toMatchObject({ ip: null, user_agent: null, actor_name: null })
    })

    it("is read-only, for our team only", async () => {
      const { product } = await variant("Saree")
      await api.post(`/admin/products/${product}`, { subtitle: "Soft" }, admin)
      const [row] = await until(`id=${product}`, (r) => r.length > 0)
      const audit: AuditLogModuleService = getContainer().resolve(AUDIT_LOG_MODULE)
      await expect(audit.updateAuditEvents({ id: row.id, action: "nothing" })).rejects.toThrow()
      await expect(audit.deleteAuditEvents(row.id)).rejects.toThrow()
      expect((await api.delete(`/admin/v1/audit-events/${row.id}`, admin).catch(fail)).status).toBe(404)
      expect((await api.get("/admin/v1/audit-events").catch(fail)).status).toBe(401)
      const { projectConfig } = getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const seller = generateJwtToken({ actor_id: "selu_1", actor_type: "seller_user", auth_identity_id: "authid_1", app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })
      expect((await api.get("/admin/v1/audit-events", { headers: { authorization: `Bearer ${seller}` } }).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/audit-events?limit=51", admin).catch(fail)).status).toBe(400)
    })
  },
})
