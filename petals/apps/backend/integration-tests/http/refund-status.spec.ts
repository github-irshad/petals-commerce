import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { finishRefund, lastRefund, pay, refundMessage, rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { loadPackage } from "../../src/lib/order-care/package"
import { checkOpenRefunds } from "../../src/lib/order-care/refund-settle"
import { retryPackageRefunds } from "../../src/lib/order-care/refunds"
import { checkOrphanRefunds, refundPaymentsWithoutOrder } from "../../src/lib/payment-orphans"
import { razorpayPaymentSource } from "../../src/modules/payment-razorpay/orphans"
import { razorpayRefundSource } from "../../src/modules/payment-razorpay/refunds"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const HOUR = 3_600_000
const later = (hours: number) => new Date(Date.now() + hours * HOUR)

// A refund is done only once Razorpay has paid it (EC-297, lifecycles §7).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let admin: Who
    let asha: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000]])
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      admin = await adminHeaders(container)
      asha = await shopper(api, shop.store, codes)("9811111111")
    })
    afterEach(() => jest.restoreAllMocks())

    const send = ({ body, headers }: ReturnType<typeof refundMessage>) => api.post("/hooks/payment/razorpay_razorpay", body, { headers })
    const rowOf = async (orderId: string) => (await (getContainer().resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ order_id: orderId }))[0] as Row
    const until = async (done: () => Promise<boolean>) => {
      for (let i = 0; i < 40; i++) {
        if (await done()) return
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("Nothing changed in 10 seconds.")
    }
    const refundsAsked = () => rzp.calls.filter((c) => c.startsWith("GET /refunds/")).length
    /** What the package's order in Medusa shows as given back. */
    const givenBack = async (orderId: string) => {
      const rows = await getContainer().resolve(Modules.ORDER).listOrderTransactions({ order_id: orderId, reference: "refund" } as never)
      return rows.reduce((a, t) => a - Number(t.amount), 0)
    }

    it("shows a refund as on the way until Razorpay's signed message says it is paid", async () => {
      const container = getContainer()
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      rzp.refundStatus = "pending"
      const { data } = await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/cancel`, { reason: "changed_mind" }, asha)
      expect(data.package.refund.status).toBe("pending")
      const refund = async () => (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0].cancel.refund
      expect(await refund()).toMatchObject({ status: "processing", label: "Refund on the way" })
      expect(await rowOf(pkg)).toMatchObject({ status: "processing", provider_refund_id: lastRefund().id, refunded_at: null })

      // However long it takes, it is never sent again.
      await retryPackageRefunds(container, { now: later(48) })
      expect(rzp.refunds).toHaveLength(1)

      // Forged, or early (Razorpay itself says it is still pending): nothing changes.
      const id = lastRefund().id
      await send(refundMessage(id, "processed", "wrong-secret"))
      await send(refundMessage(id, "failed"))
      await until(async () => refundsAsked() === 1)
      await new Promise((r) => setTimeout(r, 1000))
      expect(refundsAsked()).toBe(1)
      expect((await rowOf(pkg)).status).toBe("processing")

      // Paid, and told twice.
      finishRefund(id, "processed")
      await send(refundMessage(id, "processed"))
      await until(async () => (await rowOf(pkg)).status === "refunded")
      const paidAt = (await rowOf(pkg)).refunded_at
      expect(paidAt).toBeTruthy()
      await send(refundMessage(id, "processed"))
      await until(async () => refundsAsked() === 3)
      await new Promise((r) => setTimeout(r, 500))
      expect((await rowOf(pkg)).refunded_at).toEqual(paidAt)
      expect(await refund()).toMatchObject({ status: "refunded", label: "Refunded" })
      expect(rzp.refunds).toHaveLength(1)
    })

    it("puts a refund that fails later back to failed, shows it in admin and sends it once more", async () => {
      const container = getContainer()
      const { group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      const share = Number(group.allocations[0].amount)
      rzp.refundStatus = "pending"
      await api.post(`/admin/v1/packages/${pkg}/cancel`, { reason: "seller_cannot_fulfil" }, admin)
      const first = lastRefund()
      expect(await givenBack(pkg)).toBeCloseTo(share, 2)

      finishRefund(first.id, "failed")
      await send(refundMessage(first.id, "failed"))
      await until(async () => (await rowOf(pkg)).status === "failed")
      const { data: list } = await api.get("/admin/v1/package-refunds?status=failed", admin)
      expect(list.refunds[0]).toMatchObject({ order_id: pkg, status: "failed", error: "The payment provider couldn't complete this refund.", refunded_at: null })
      // Medusa no longer counts it as given back, on the payment or on the order.
      expect(await givenBack(pkg)).toBe(0)
      expect((await loadPackage(container, pkg))!.payments[0].refunded).toBe(0)

      // Told again: still one failure.
      await send(refundMessage(first.id, "failed"))
      await until(async () => refundsAsked() === 2)
      await new Promise((r) => setTimeout(r, 500))
      expect((await rowOf(pkg)).rounds).toBe(1)

      // The retry sends a new refund (Razorpay refuses the old receipt), once.
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 0, failed: 0 })
      const second = lastRefund()
      expect(second.id).not.toBe(first.id)
      expect([first.receipt, second.receipt]).toEqual([(await rowOf(pkg)).id, `${(await rowOf(pkg)).id}_1`])
      expect((await rowOf(pkg)).status).toBe("processing")
      await retryPackageRefunds(container, { now: later(48) })
      expect(rzp.refunds).toHaveLength(2)

      // A late copy of the first message can't undo the second refund.
      await send(refundMessage(first.id, "failed"))
      await until(async () => refundsAsked() === 3)
      await new Promise((r) => setTimeout(r, 500))
      expect(await rowOf(pkg)).toMatchObject({ status: "processing", provider_refund_id: second.id })

      finishRefund(second.id, "processed")
      await send(refundMessage(second.id, "processed"))
      await until(async () => (await rowOf(pkg)).status === "refunded")
      expect(await givenBack(pkg)).toBeCloseTo(share, 2)
      expect((await loadPackage(container, pkg))!.payments[0].refunded).toBeCloseTo(share, 2)
    })

    it("finds out by itself when the message is lost, asking less and less often, and completes the return", async () => {
      const container = getContainer()
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["items.id"], filters: { id: pkg } })
      const { data: made } = await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/returns`, { items: [{ line_item_id: (rows[0] as Row).items[0].id, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }, asha)
      const move = async (to: string) => (await api.post(`/admin/v1/returns/${made.return.id}/status`, { to }, admin)).data.return as Row
      rzp.refundStatus = "pending"
      for (const to of ["pickup_scheduled", "picked_up", "received"]) await move(to)
      expect(await move("accepted")).toMatchObject({ status: "accepted", refund: { status: "processing" } })

      // Not asked again within the hour; then hourly.
      await checkOpenRefunds(container)
      expect(refundsAsked()).toBe(0)
      expect(await checkOpenRefunds(container, { now: later(1.1) })).toEqual({ refunded: 0, failed: 0 })
      expect(refundsAsked()).toBe(1)
      // After a day, only every 6 hours.
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const row = await rowOf(pkg)
      await care.updatePackageRefunds({ id: row.id, provider_checked_at: later(25) })
      await checkOpenRefunds(container, { now: later(30) })
      expect(refundsAsked()).toBe(1)

      finishRefund(lastRefund().id, "processed")
      expect(await checkOpenRefunds(container, { now: later(31.5) })).toEqual({ refunded: 1, failed: 0 })
      expect((await api.get(`/admin/v1/returns/${made.return.id}`, admin)).data.return.status).toBe("refunded")
      await checkOpenRefunds(container, { now: later(100) })
      expect(refundsAsked()).toBe(2)
      expect(rzp.refunds).toHaveLength(1)
    })

    it("moves on to a new key when a refund whose answer was lost has failed since", async () => {
      const container = getContainer()
      const { group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      rzp.refundStatus = "pending"
      rzp.timeoutAfterRefund = 1
      await api.post(`/admin/v1/packages/${pkg}/cancel`, { reason: "seller_cannot_fulfil" }, admin)
      expect((await rowOf(pkg)).status).toBe("failed")
      finishRefund(lastRefund().id, "failed")
      rzp.refundStatus = "processed"
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 0, failed: 1 })
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 1, failed: 0 })
      expect(rzp.refunds).toHaveLength(2)
      expect(await rowOf(pkg)).toMatchObject({ status: "refunded", rounds: 1 })
    })

    it("follows the refund of a payment without an order the same way, also when it fails days later", async () => {
      const container = getContainer()
      const source = razorpayPaymentSource()!
      const statuses = razorpayRefundSource()!
      // Our own checkout's order: paid, but on no bag any more.
      await placeOrder(api, container, shop, ["Saree"], asha)
      const [ours] = [...rzp.orders.values()]
      rzp.orders.set("order_left", { ...ours, id: "order_left", notes: { ...ours.notes, session_id: "payses_01GONE" } })
      pay("order_left", "captured")
      rzp.refundStatus = "pending"
      const run = () => refundPaymentsWithoutOrder(container, source, { quietMinutes: 0 })
      const list = async () => (await api.get("/admin/v1/payment-checks/refunds", admin)).data.refunds[0] as Row
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0, sent: 1 })
      const first = lastRefund()
      expect(await list()).toMatchObject({ status: "pending", provider_refund_id: first.id })
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0 })

      finishRefund(first.id, "failed")
      await send(refundMessage(first.id, "failed"))
      await until(async () => (await list()).status === "failed")
      expect((await list()).error).toMatch(/couldn't complete/)

      expect(await checkOrphanRefunds(container, source, statuses, { now: later(240) })).toEqual({ refunded: 0, failed: 0, sent: 1 })
      expect(lastRefund().receipt).toBe(`${first.receipt}_1`)
      finishRefund(lastRefund().id, "processed")
      expect(await checkOrphanRefunds(container, source, statuses, { now: later(250) })).toEqual({ refunded: 1, failed: 0, sent: 0 })
      expect(await list()).toMatchObject({ status: "refunded", error: null, attempts: 2 })
      await run()
      expect(rzp.refunds).toHaveLength(2)
    })
  },
})
