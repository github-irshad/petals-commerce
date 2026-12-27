import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, sellerLogin, setUpShop, shopper, type Who } from "../helpers/shop"
import { listOrderProfit } from "../../src/lib/order-profit/view"
import { runPayouts } from "../../src/lib/payouts/run"
import { PAYOUT_MODULE } from "../../src/modules/payout"

jest.setTimeout(6 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const later = (days: number) => new Date(Date.now() + days * 86_400_000)

// What each order earned or cost us (#203).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    afterEach(() => jest.restoreAllMocks())

    it("matches the seller's ledger, turns final, and filters by seller, category, loss, period and checkout", async () => {
      stubRazorpay()
      const container = getContainer()
      const shop = await setUpShop(container, [["blr", "Saree", 1550], ["kochi", "Bangle", 100]])
      const products = container.resolve(Modules.PRODUCT)
      const parent = await products.createProductCategories({ name: "Clothing" })
      const sarees = await products.createProductCategories({ name: "Sarees", parent_category_id: parent.id })
      await products.updateProducts(shop.productIds.Saree, { category_ids: [sarees.id] })
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      const asha = await shopper(api, shop.store, codes)("9811111111")
      const admin = await adminHeaders(container)
      const seller = await sellerLogin(container, shop.sellers.blr, "ravi@blr.test")
      const get = async (query: string, who: Who = admin) => (await api.get(`/admin/v1/order-profit?${query}`, who)).data as Row

      const { group } = await placeOrder(api, container, shop, ["Saree", "Bangle"], asha)
      const { data: placed } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_terms", fields: ["order_id", "seller_id"], filters: { order_group_id: group.id } })
      const saree = placed.find((t) => t.seller_id === shop.sellers.blr)!.order_id
      const bangle = placed.find((t) => t.seller_id === shop.sellers.kochi)!.order_id
      await deliver(container, saree)

      const all = await get("")
      expect(all).toMatchObject({ count: 2, totals: { orders: 2, losses: 1, not_final: 2 } })
      const one = all.orders.find((o: Row) => o.id === saree)
      expect(one).toMatchObject({ number: expect.stringMatching(/^SBM-\d+$/), final: false, packages: 1, sellers: [{ name: "blr-looms" }], running: 40, lines: { commission: 232.5, fixed_fee: 20, courier_out: -75, coupons: 0 } })
      expect(one.net).toBeGreaterThan(0)
      expect(all.totals.net).toBeCloseTo(all.orders.reduce((a: number, o: Row) => a + o.net, 0), 2)

      // ₹100 can't carry a courier: a loss, and the only one listed.
      expect((await get("loss=true")).orders.map((o: Row) => o.id)).toEqual([bangle])
      expect((await get(`seller_id=${shop.sellers.kochi}`)).orders.map((o: Row) => o.id)).toEqual([bangle])
      // A category covers its sub-categories.
      expect((await get(`category_id=${parent.id}`)).orders.map((o: Row) => o.id)).toEqual([saree])
      expect(await get("from=2026-01-01&to=2026-01-31")).toMatchObject({ count: 0, orders: [], totals: { net: 0 } })
      expect(await get("limit=1&offset=1")).toMatchObject({ count: 2, orders: [{}], totals: { orders: 2 } })
      const checkout = await get("by=checkout")
      expect(checkout).toMatchObject({ count: 1, orders: [{ id: group.id, packages: 2, net: all.totals.net }] })
      expect(checkout.orders[0].sellers).toHaveLength(2)

      // Once settled, the same fees are on the ledger, and a claim we paid shows as our cost.
      await runPayouts(container, later(8))
      const ledger = container.resolve(PAYOUT_MODULE) as any
      const rows = (await ledger.listPayoutLedgerEntries({ order_id: saree })) as Row[]
      const posted = (type: string) => rows.filter((r) => r.type === type).reduce((a, r) => a + Number(r.amount), 0)
      expect([one.lines.commission, one.lines.fixed_fee]).toEqual([-posted("commission"), -posted("fixed_fee")])
      await ledger.createPayoutLedgerEntries({ seller_id: shop.sellers.blr, order_id: saree, type: "adjustment", amount: 30, note: "Claim" })
      const after = await listOrderProfit(container, { by: "package", limit: 20, offset: 0, seller_id: shop.sellers.blr }, later(8))
      expect(after.orders[0]).toMatchObject({ final: true, lines: { adjustments: -30 }, net: Math.round((one.net - 30) * 100) / 100 })

      expect((await api.get("/admin/v1/order-profit", seller).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/order-profit?from=2026-02-30", admin).catch(fail)).status).toBe(400)
      expect((await api.get("/admin/v1/order-profit?from=2026-03-02&to=2026-03-01", admin).catch(fail)).status).toBe(400)
    })
  },
})
