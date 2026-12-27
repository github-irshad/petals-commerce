import { randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, sellerLogin, setUpShop, shopper, type Who } from "../helpers/shop"
import { runPayouts } from "../../src/lib/payouts/run"
import { encrypt } from "../../src/lib/sensitive-data"
import { PAYOUT_MODULE } from "../../src/modules/payout"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(6 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const DAY = 86_400_000
const paise = (n: unknown) => Math.round(Number(n) * 100)

// The seller's ledger, the nightly run, payouts and statements (#121).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let asha: Who
    let admin: Who
    let blr: Who
    let kochi: Who

    const sellers = () => getContainer().resolve(SELLER_MODULE) as any
    const ledger = () => getContainer().resolve(PAYOUT_MODULE) as any
    const later = (days: number) => new Date(Date.now() + days * DAY)
    const bank = (sellerId: string, n: string) => sellers().createSellerBankAccounts({ seller_id: sellerId, account_holder: "Asha Looms", account_number_encrypted: encrypt(`0000${n}`), account_number_hash: n, account_last4: n, ifsc: "HDFC0000001" })
    const buy = async (lines: string[], method: "online" | "cod" = "online") => {
      const { orderId, group } = await placeOrder(api, getContainer(), shop, lines, asha, method)
      return { orderId, pkg: group.allocations[0].order_id }
    }
    const giveBack = async (o: { orderId: string; pkg: string }, reason: string) => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["items.id"], filters: { id: o.pkg } })
      const items = [{ line_item_id: (data[0] as Row).items[0].id, quantity: 1, reason, photo_ids: [] }]
      return (await api.post(`/store/v1/orders/${o.orderId}/packages/${o.pkg}/returns`, { items, pickup: { type: "delivery" } }, asha)).data.return as Row
    }
    const move = async (id: string, steps: string[]) => {
      for (const to of steps) await api.post(`/admin/v1/returns/${id}/status`, { to }, admin)
    }
    const amounts = async (orderId: string) => Object.fromEntries((await ledger().listPayoutLedgerEntries({ order_id: orderId })).map((e: Row) => [e.type, Number(e.amount)]))
    const page = async (who: Who) => (await api.get("/seller/v1/payouts", who)).data as Row

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 1550], ["blr", "Dupatta", 800]])
      await sellers().updateSellers({ id: shop.sellers.blr, gstin_encrypted: encrypt("29AAACK1234C1Z2") })
      await bank(shop.sellers.blr, "4821")
      blr = await sellerLogin(container, shop.sellers.blr, "ravi@blr.test")
      kochi = await sellerLogin(container, shop.sellers.kochi, "anu@kochi.test")
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      asha = await shopper(api, shop.store, codes)("9811111111")
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    it("pays a delivered order after 7 days, once, what the order page promised, with a statement only its seller can read", async () => {
      const o = await buy(["Saree"])
      const promised = (await api.get(`/seller/v1/orders/${o.pkg}`, blr)).data.earnings.net.platform as number
      expect(await page(blr)).toMatchObject({ next: null, on_hold: { amount: promised, orders: 1 }, bank_last4: "4821", hold: null })
      await deliver(getContainer(), o.pkg)
      expect(await page(blr)).toMatchObject({ next: { amount: promised, orders: 1 }, on_hold: { amount: 0, orders: 0 } })
      expect((await api.get("/seller/v1/dashboard", blr)).data.dashboard).toMatchObject({ next_payout: { amount: promised } })

      expect(await runPayouts(getContainer(), later(6))).toMatchObject({ settled: 0, payouts: 0 })
      expect(await runPayouts(getContainer(), later(8))).toMatchObject({ settled: 1, payouts: 1, held: 0 })
      // The same night again, and the night after.
      expect(await runPayouts(getContainer(), later(8))).toMatchObject({ settled: 0, payouts: 0 })
      expect(await runPayouts(getContainer(), later(9))).toMatchObject({ settled: 0, payouts: 0 })

      const { payouts, next, balance } = await page(blr)
      expect(payouts).toHaveLength(1)
      expect(payouts[0]).toMatchObject({ amount: promised, orders: 1, status: "scheduled", bank_last4: "4821", sales: 1550, fees: -297.95 })
      expect([next, balance]).toEqual([null, 0])
      // The ledger balances to zero after the run.
      const rows = await ledger().listPayoutLedgerEntries({ seller_id: shop.sellers.blr })
      expect(rows.reduce((a: number, r: Row) => a + paise(r.amount), 0)).toBe(0)
      expect(rows.every((r: Row) => r.payout_id === payouts[0].id)).toBe(true)

      const statement = await api.get(`/seller/v1/payouts/${payouts[0].id}/statement`, blr)
      expect(statement.headers["content-type"]).toMatch(/text\/csv/)
      const [head, line, total] = (statement.data as string).trim().split("\r\n").map((l) => l.split(","))
      expect(line[0]).toMatch(/^SBM-\d+$/)
      expect(Number(line[head.indexOf("You get")])).toBe(promised)
      expect(Number(total[head.indexOf("You get")])).toBe(promised)

      // Another seller, a shopper and a stranger see nothing.
      expect((await api.get(`/seller/v1/payouts/${payouts[0].id}/statement`, kochi).catch(fail)).status).toBe(404)
      expect(await page(kochi)).toMatchObject({ payouts: [], count: 0, next: null, on_hold: { orders: 0 } })
      expect((await api.get("/seller/v1/payouts", asha).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/payouts", blr).catch(fail)).status).toBe(401)
    })

    it("waits for an open return, takes a decided one off, and corrects an order already paid", async () => {
      const early = await buy(["Saree"])
      await deliver(getContainer(), early.pkg)
      const wrong = await giveBack(early, "changed_mind")
      expect(await runPayouts(getContainer(), later(20))).toMatchObject({ settled: 0 })
      expect(await page(blr)).toMatchObject({ next: null, on_hold: { orders: 1 } })
      await move(wrong.id, [...(wrong.status === "approved" ? [] : ["approved"]), "pickup_scheduled", "picked_up", "received", "accepted"])
      expect(await runPayouts(getContainer(), later(20))).toMatchObject({ settled: 1, payouts: 0 })
      const back = await amounts(early.pkg)
      expect(back).toMatchObject({ sale: 1550, refund: -1550 })
      expect(back.commission).toBeUndefined()

      // Paid first; our team then takes a late return (sent through the module, as the window has closed).
      const o = await buy(["Dupatta"])
      await deliver(getContainer(), o.pkg)
      expect(await runPayouts(getContainer(), later(21))).toMatchObject({ settled: 1, payouts: 1 })
      const late = await giveBack(o, "too_small")
      await move(late.id, [...(late.status === "approved" ? [] : ["approved"]), "pickup_scheduled", "picked_up", "received", "accepted"])
      expect(await runPayouts(getContainer(), later(22))).toMatchObject({ settled: 1, payouts: 0 })
      const { balance, next } = await page(blr)
      expect(balance).toBeLessThan(-80)
      expect(next).toBeNull()
      const rows = await ledger().listPayoutLedgerEntries({ order_id: o.pkg })
      // Append-only: the first amounts are still there, and the order nets to what it is worth now.
      expect(rows.filter((r: Row) => r.type === "commission")).toHaveLength(2)
      expect(rows.filter((r: Row) => r.type === "commission").reduce((a: number, r: Row) => a + paise(r.amount), 0)).toBe(0)
    })

    it("pays nobody on hold or without a bank account, and lets our team record what happened", async () => {
      const o = await buy(["Saree"])
      await deliver(getContainer(), o.pkg)
      await sellers().updateSellers({ id: shop.sellers.blr, payouts_held_until: later(30) })
      expect(await runPayouts(getContainer(), later(8))).toMatchObject({ settled: 1, payouts: 0, held: 1 })
      expect(await page(blr)).toMatchObject({ hold: "bank_check", next: { orders: 1 } })
      await sellers().updateSellers({ id: shop.sellers.blr, payouts_held_until: null })

      const fix = { seller_id: shop.sellers.blr, amount: 100, note: "Claim accepted: item came back damaged", idempotency_key: randomUUID() }
      const [a, b] = await Promise.all([api.post("/admin/v1/payout-adjustments", fix, admin), api.post("/admin/v1/payout-adjustments", fix, admin)])
      expect(a.data.adjustment.id).toBe(b.data.adjustment.id)
      expect((await api.post("/admin/v1/payout-adjustments", { ...fix, seller_id: shop.sellers.kochi, order_id: o.pkg, idempotency_key: randomUUID() }, admin).catch(fail)).status).toBe(400)
      expect((await api.post("/admin/v1/payout-adjustments", fix, blr).catch(fail)).status).toBe(401)

      expect((await api.post("/admin/v1/payouts/run", {}, admin)).data.run).toMatchObject({ payouts: 1 })
      const { payouts } = (await api.get("/admin/v1/payouts?status=scheduled", admin)).data
      expect(payouts).toHaveLength(1)
      expect(payouts[0]).toMatchObject({ seller: { name: "blr-looms", hold: null }, provider: "manual", other: expect.any(Number), moves: ["processing", "paid", "failed"] })
      const status = (body: Row) => api.post(`/admin/v1/payouts/${payouts[0].id}/status`, body, admin).catch(fail)
      expect((await status({ to: "paid" })).status).toBe(400)
      expect((await status({ to: "failed", note: "Bank refused the account" })).data.payout.status).toBe("failed")
      // Failed is still owed: another run never makes a second payout of it.
      expect(await runPayouts(getContainer(), later(9))).toMatchObject({ payouts: 0 })
      expect((await status({ to: "scheduled" })).data.payout.status).toBe("scheduled")
      expect((await status({ to: "paid", reference: "UTR123456" })).data.payout.status).toBe("paid")
      expect((await status({ to: "failed", note: "x" })).status).toBe(400)
      expect((await page(blr)).payouts[0]).toMatchObject({ status: "paid", reference: "UTR123456" })
      expect((await api.get(`/admin/v1/payouts/${payouts[0].id}/statement`, admin)).data).toContain("Claim accepted")
    })

    it("leaves a correction saved while a payout is being made for the next payout", async () => {
      const o = await buy(["Saree"])
      await deliver(getContainer(), o.pkg)
      const svc = ledger()
      const createPayouts = svc.createPayouts.bind(svc)
      let late: Row | undefined
      const spy = jest.spyOn(svc, "createPayouts").mockImplementation(async (...args: any[]) => {
        late = await svc.createPayoutLedgerEntries({ seller_id: shop.sellers.blr, type: "adjustment", amount: 100, note: "Saved meanwhile" })
        return createPayouts(...args)
      })
      expect(await runPayouts(getContainer(), later(8))).toMatchObject({ payouts: 1 })
      spy.mockRestore()
      expect(late).toBeDefined()
      expect((await svc.retrievePayoutLedgerEntry(late!.id)).payout_id).toBeNull()
      expect(await runPayouts(getContainer(), later(9))).toMatchObject({ payouts: 1 })
      const [next] = await svc.listPayouts({}, { order: { created_at: "DESC" }, take: 1 })
      expect(Number(next.amount)).toBe(100)
    })
  },
})
