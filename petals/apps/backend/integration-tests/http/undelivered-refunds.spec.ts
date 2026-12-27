import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { refundMissedUndelivered, refundUndelivered, undeliveredShipment } from "../../src/lib/order-care/undelivered"
import { retryPackageRefunds } from "../../src/lib/order-care/refunds"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"

jest.setTimeout(5 * 60 * 1000)

type Row = Record<string, any>
const COURIER = { courier_name: "Delhivery", awb: "dl1234567", tracking_url: "https://track.example.com/DL1234567" }
const paise = (n: number) => Math.round(n * 100)

// Paid packages that never arrived are refunded once, by why (#268, lifecycles §4.1, §7).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let asha: Who
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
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

    const step = (pkg: string, body: Row) => api.post(`/admin/v1/packages/${pkg}/shipment/events`, body, admin)
    const buy = async (lines: string[], method: "online" | "cod" = "online") => {
      const { orderId, group } = await placeOrder(api, getContainer(), shop, lines, asha, method)
      const pkgs = await Promise.all(
        group.allocations.map(async (a: Row) => {
          const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["shipping_total", "item_total"], filters: { id: a.order_id } })
          await api.post(`/admin/v1/packages/${a.order_id}/shipment`, COURIER, admin)
          return { id: a.order_id as string, paid: Number(a.amount), items: Number((data[0] as Row).item_total), delivery: Number((data[0] as Row).shipping_total) }
        })
      )
      return { orderId, pkgs }
    }
    const comeBack = async (pkg: string, ndr_reason: string) => {
      for (const body of [{ step: "out_for_delivery" }, { step: "delivery_attempted", ndr_reason }, { step: "rto_initiated" }, { step: "rto_delivered" }]) await step(pkg, body)
    }
    const refundsOf = (pkg: string) => (getContainer().resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ order_id: pkg }) as Promise<Row[]>
    /** The refund runs on the event: wait until it is there and has ended. */
    const settled = async (pkg: string) => {
      for (let n = 0; n < 50; n++) {
        const rows = await refundsOf(pkg)
        if (rows.length && !["pending", "processing"].includes(rows[0].status)) return rows
        await new Promise((r) => setTimeout(r, 100))
      }
      throw new Error("No refund was made")
    }

    it("gives back everything, delivery included, when the courier loses one package of two, exactly once", async () => {
      const container = getContainer()
      const { orderId, pkgs } = await buy(["Saree", "Mundu"])
      const [lost, other] = pkgs
      await step(lost.id, { step: "lost" })
      const rows = await settled(lost.id)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ kind: "undelivered", status: "refunded", amount: lost.paid, breakdown: { case: "courier_failed", delivery: lost.delivery } })
      // Again, together, and by the catch-up job: still one refund.
      const shipment = (await undeliveredShipment(container, rows[0].source_id))!
      await Promise.all([refundUndelivered(container, shipment), refundUndelivered(container, shipment)])
      expect(await refundMissedUndelivered(container)).toBe(0)
      expect(rzp.refunds).toEqual([paise(lost.paid)])
      expect(await refundsOf(other.id)).toEqual([])
      const seen = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages
      expect(seen.find((p: Row) => p.order_id === lost.id).cancel.undelivered_refund).toMatchObject({ status: "refunded", label: "Refunded", amount: lost.paid })
      expect(seen.find((p: Row) => p.order_id === other.id).cancel.undelivered_refund).toBeNull()
    })

    it("lets why it came back decide what the shopper gets", async () => {
      const refused = (await buy(["Saree"])).pkgs[0]
      await comeBack(refused.id, "refused")
      const gateway = Math.round(paise(refused.paid) * 0.0236) / 100
      expect((await settled(refused.id))[0]).toMatchObject({ amount: Math.round((refused.items - 80 - gateway) * 100) / 100, breakdown: { case: "refused_prepaid", delivery: 0, return_courier: 80, gateway } })
      const away = (await buy(["Saree"])).pkgs[0]
      await comeBack(away.id, "not_home")
      expect((await settled(away.id))[0]).toMatchObject({ amount: away.items, breakdown: { case: "not_reached_prepaid", delivery: 0 } })
      const courier = (await buy(["Saree"])).pkgs[0]
      await comeBack(courier.id, "courier_refused")
      expect((await settled(courier.id))[0]).toMatchObject({ amount: courier.paid, breakdown: { case: "courier_failed", delivery: courier.delivery } })
    })

    it("refunds nothing on cash on delivery, and the job catches a missed refund and one that failed", async () => {
      const container = getContainer()
      const cod = (await buy(["Mundu"], "cod")).pkgs[0]
      await comeBack(cod.id, "refused")
      expect(await refundMissedUndelivered(container)).toBe(0)
      expect(await refundsOf(cod.id)).toEqual([])

      rzp.failRefunds = 1
      const paid = (await buy(["Saree"])).pkgs[0]
      await step(paid.id, { step: "lost" })
      const [failed] = await settled(paid.id)
      expect(failed.status).toBe("failed")
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 1, failed: 0 })
      // As if the event had never been heard.
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const second = (await buy(["Saree"])).pkgs[0]
      const spy = jest.spyOn(care, "createPackageRefunds").mockRejectedValueOnce(new Error("database down"))
      await step(second.id, { step: "lost" })
      for (let n = 0; n < 50 && !spy.mock.calls.length; n++) await new Promise((r) => setTimeout(r, 100))
      expect(await refundsOf(second.id)).toEqual([])
      expect(await refundMissedUndelivered(container)).toBe(1)
      expect((await settled(second.id))[0]).toMatchObject({ status: "refunded", amount: second.paid })
      expect(rzp.refunds).toHaveLength(2)
    })
  },
})
