import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, pack, placeOrder, setUpShop, ship, shopper, type Who } from "../helpers/shop"
import { retryPackageRefunds } from "../../src/lib/order-care/refunds"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { careInProgress } from "../../src/lib/order-care/privacy"
import { exportShopperData } from "../../src/lib/shopper-account"
import { eraseShopperAccountWorkflow } from "../../src/workflows/erase-shopper-account"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Package cancellations and their refunds (#44, lifecycles §4, §7).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>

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
    })
    afterEach(() => jest.restoreAllMocks())

    const reserved = async (title: string) => {
      const [level] = await getContainer().resolve(Modules.INVENTORY).listInventoryLevels({ inventory_item_id: shop.inventory[title] })
      return Number(level.reserved_quantity)
    }
    const cancel = (orderId: string, pkg: string, who: Who, body: Row = { reason: "changed_mind" }) => api.post(`/store/v1/orders/${orderId}/packages/${pkg}/cancel`, body, who)

    it("cancels one seller's package straight away and refunds only its share, once", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order
      expect(detail.status).toBe("placed")
      const mundu = detail.packages.find((p: Row) => p.seller_name === "kochi-craft")
      expect(mundu.cancel).toMatchObject({ option: "instant", status: null })
      const share = Number(group.allocations.find((a) => a.order_id === mundu.order_id)!.amount)
      expect(await reserved("Mundu")).toBe(1)

      // Not the owner, signed out, a package of another order, no reason: refused.
      expect((await cancel(orderId, mundu.order_id, ravi).catch(fail)).status).toBe(404)
      expect((await cancel(orderId, mundu.order_id, shop.store).catch(fail)).status).toBe(401)
      expect((await cancel(orderId, mundu.order_id, asha, {}).catch(fail)).status).toBe(400)
      expect((await cancel(orderId, mundu.order_id, asha, { reason: "other" }).catch(fail)).status).toBe(400)
      expect((await cancel(orderId, mundu.order_id, asha, { reason: "changed_mind", amount: 1 }).catch(fail)).status).toBe(400)

      const { data } = await cancel(orderId, mundu.order_id, asha)
      expect(data.package).toMatchObject({ order_id: mundu.order_id, cancellation: "cancelled", refund: { status: "refunded", amount: share } })
      expect(rzp.refunds).toEqual([Math.round(share * 100)])
      expect(await reserved("Mundu")).toBe(0)
      expect(await reserved("Saree")).toBe(1)

      const after = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order
      expect(after.status).toBe("partially_cancelled")
      expect(after.status_label).toBe("Some items cancelled")
      const p = after.packages.find((x: Row) => x.order_id === mundu.order_id)
      expect(p).toMatchObject({ status: "cancelled", cancel: { option: "none", status: "cancelled", reason: "Changed my mind", refund: { status: "refunded", label: "Refunded", amount: share } } })
      const list = (await api.get("/store/v1/orders", asha)).data.orders[0]
      expect(list.status).toBe("partially_cancelled")

      // Twice: refused, and no second refund.
      expect((await cancel(orderId, mundu.order_id, asha).catch(fail)).status).toBe(400)
      expect(rzp.refunds).toHaveLength(1)
      await retryPackageRefunds(getContainer())
      expect(rzp.refunds).toHaveLength(1)

      // The other package too: the whole order is cancelled, everything refunded.
      const saree = detail.packages.find((x: Row) => x.order_id !== mundu.order_id)
      await cancel(orderId, saree.order_id, asha)
      expect(rzp.refunds.reduce((a, b) => a + b, 0)).toBe(Math.round(Number(group.allocations.reduce((a, x) => a + Number(x.amount), 0)) * 100))
      expect((await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.status).toBe("cancelled")
    })

    it("lets the shopper only ask once packed; the team approves or refuses; shipped can't be cancelled", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9833333333")
      const { orderId, group } = await placeOrder(api, container, shop, ["Mundu"], asha)
      const pkg = group.allocations[0].order_id
      await pack(container, pkg)
      expect((await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0].cancel.option).toBe("request")

      const asked = await cancel(orderId, pkg, asha, { reason: "found_cheaper" })
      expect(asked.data.package.cancellation).toBe("requested")
      expect(rzp.refunds).toEqual([])
      expect((await cancel(orderId, pkg, asha).catch(fail)).status).toBe(400)
      const view = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(view).toMatchObject({ status: "packed", cancel: { option: "requested", status: "requested" } })

      // The team's queue; refusing needs a note the shopper sees.
      const { data: queue } = await api.get("/admin/v1/package-cancellations?status=requested", admin)
      const request = queue.cancellations.find((c: Row) => c.order_id === pkg)
      expect(request).toMatchObject({ status: "requested", stage: "packed", reason_label: "Found it cheaper elsewhere" })
      expect((await api.get("/admin/v1/package-cancellations", asha).catch(fail)).status).toBe(401)
      expect((await api.post(`/admin/v1/package-cancellations/${request.id}`, { decision: "reject" }, admin).catch(fail)).status).toBe(400)
      await api.post(`/admin/v1/package-cancellations/${request.id}`, { decision: "reject", note: "Already with the courier." }, admin)
      expect((await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0].cancel).toMatchObject({ option: "request", status: "rejected", note: "Already with the courier." })
      expect((await api.post(`/admin/v1/package-cancellations/${request.id}`, { decision: "approve" }, admin).catch(fail)).status).toBe(400)

      // Asked again and approved: fulfilment cancelled, package cancelled and refunded.
      await cancel(orderId, pkg, asha, { reason: "changed_mind" })
      const again = (await api.get("/admin/v1/package-cancellations?status=requested", admin)).data.cancellations.find((c: Row) => c.order_id === pkg)
      const approved = await api.post(`/admin/v1/package-cancellations/${again.id}`, { decision: "approve" }, admin)
      expect(approved.data.refund).toMatchObject({ status: "refunded" })
      expect(rzp.refunds).toHaveLength(1)
      const panel = (await api.get(`/admin/v1/packages/${pkg}`, admin)).data.package
      expect(panel).toMatchObject({ status: "cancelled", cancellable: false })
      expect(panel.refunds).toHaveLength(1)

      // Shipped: nobody can cancel it.
      const second = await placeOrder(api, container, shop, ["Saree"], asha)
      const shipped = second.group.allocations[0].order_id
      await ship(container, shipped, await pack(container, shipped))
      expect((await api.get(`/store/v1/orders/${second.orderId}`, asha)).data.order.packages[0].cancel.option).toBe("none")
      expect((await cancel(second.orderId, shipped, asha).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/packages/${shipped}/cancel`, { reason: "seller_cannot_fulfil" }, admin).catch(fail)).status).toBe(400)
      expect(rzp.refunds).toHaveLength(1)
    })

    it("keeps the package cancelled when the refund fails, and retries it once later", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9844444444")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      rzp.failRefunds = 1
      const { data } = await api.post(`/admin/v1/packages/${pkg}/cancel`, { reason: "seller_cannot_fulfil" }, admin)
      expect(data.refund).toMatchObject({ status: "failed" })
      const view = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(view).toMatchObject({ status: "cancelled", cancel: { refund: { status: "failed", label: "Refund on the way" } } })
      expect(JSON.stringify(view)).not.toMatch(/trouble/)
      expect(rzp.refunds).toEqual([])
      const { data: failed } = await api.get("/admin/v1/package-refunds?status=failed", admin)
      expect(failed.refunds.map((r: Row) => r.order_id)).toContain(pkg)

      expect(await retryPackageRefunds(container)).toEqual({ refunded: 1, failed: 0 })
      expect(rzp.refunds).toEqual([Math.round(Number(group.allocations[0].amount) * 100)])
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 0, failed: 0 })
      expect(rzp.refunds).toHaveLength(1)
      // The admin retry refuses a refund that already went through.
      const row = (await (container.resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ order_id: pkg }))[0]
      expect((await api.post(`/admin/v1/package-refunds/${row.id}/retry`, {}, admin).catch(fail)).status).toBe(400)
    })

    it("cancels a COD package with nothing to refund, and blocks Medusa's own cancel on grouped orders", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9855555555")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree", "Mundu"], asha, "cod")
      // Medusa's Cancel order would refund (or not) the whole checkout: refused on grouped orders.
      expect((await api.post(`/admin/orders/${orderId}/cancel`, {}, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/orders/${group.allocations[0].order_id}/cancel`, {}, admin).catch(fail)).status).toBe(400)

      const pkg = group.allocations[0].order_id
      const { data } = await cancel(orderId, pkg, asha)
      expect(data.package).toMatchObject({ cancellation: "cancelled", refund: null })
      expect(rzp.refunds).toEqual([])
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["status"], filters: { id: pkg } })
      expect(rows[0].status).toBe("canceled")
      expect((await api.get(`/admin/v1/packages/${pkg}`, admin)).data.package.refunds).toEqual([])
    })

    it("refunds exactly once when the provider made the refund but the answer timed out", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9866666666")
      const { group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      rzp.timeoutAfterRefund = 1
      const { data } = await api.post(`/admin/v1/packages/${pkg}/cancel`, { reason: "seller_cannot_fulfil" }, admin)
      expect(data.refund.status).toBe("failed")
      // Razorpay made it, with our refund row as the receipt.
      expect(rzp.refunds).toHaveLength(1)
      const row = (await (container.resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ order_id: pkg }))[0]
      expect([...rzp.refundRows.values()].flat()[0].receipt).toBe(row.id)
      // The retry finds that refund at Razorpay instead of sending another.
      const again = await api.post(`/admin/v1/package-refunds/${row.id}/retry`, {}, admin)
      expect(again.data.refund.status).toBe("refunded")
      await retryPackageRefunds(container, { now: new Date(Date.now() + 2 * 3_600_000) })
      expect(rzp.refunds).toHaveLength(1)
      expect((await (container.resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ id: row.id }))[0].status).toBe("refunded")
    })

    it("never refunds past what was paid: Medusa's own refund is blocked and an unmatched refund stops package refunds", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9877777777")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree", "Mundu"], asha)
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["payment_collections.payments.id"], filters: { id: orderId } })
      const paymentId = (rows[0] as Row).payment_collections[0].payments[0].id
      expect((await api.post(`/admin/payments/${paymentId}/refund`, { amount: 100 }, admin).catch(fail)).status).toBe(400)
      expect(rzp.refunds).toEqual([])
      // A refund made some other way (e.g. in the provider's dashboard, recorded in Medusa).
      await container.resolve(Modules.PAYMENT).refundPayment({ payment_id: paymentId, amount: 100 })
      const before = rzp.refunds.length
      const res = await cancel(orderId, group.allocations[0].order_id, asha).catch(fail)
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/can't match/)
      expect(rzp.refunds).toHaveLength(before)
      expect((await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0].status).toBe("placed")
    })

    it("puts cancellations and refunds in the data download, and erases the shopper's details once settled", async () => {
      const container = getContainer()
      const asha = await signUp("9888888888")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      rzp.failRefunds = 1
      await cancel(orderId, pkg, asha, { reason: "other", note: "Bought for my sister, she has one" })
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const [{ customer_id: customerId }] = await care.listPackageCancellations({ order_id: pkg })
      const data = await exportShopperData(container, customerId)
      expect(data.cancellations[0]).toMatchObject({ order_id: pkg, reason: "Something else", note: "Bought for my sister, she has one" })
      expect(data.refunds[0]).toMatchObject({ order_id: pkg, status: "failed" })
      // A refund not yet settled: erasure waits.
      expect(await careInProgress(container, customerId)).toBe(true)
      const r0 = await eraseShopperAccountWorkflow(container).run({ input: { customer_id: customerId }, throwOnError: false })
      expect(String(r0.errors?.[0]?.error?.message)).toMatch(/refund in progress/)
      await retryPackageRefunds(container)
      await eraseShopperAccountWorkflow(container).run({ input: { customer_id: customerId } })
      const [c] = await care.listPackageCancellations({ order_id: pkg })
      expect(c).toMatchObject({ customer_id: null, note: null, actor_id: null, status: "cancelled", reason: "other" })
      const [r] = await care.listPackageRefunds({ order_id: pkg })
      expect(r).toMatchObject({ customer_id: null, upi_encrypted: null, status: "refunded" })
    })
  },
})
