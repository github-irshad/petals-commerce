import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, pack, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { PACKAGE_TRACKING_MODULE } from "../../src/modules/package-tracking"
import { recordShipmentEventWorkflow } from "../../src/workflows/record-shipment-event"
import { returnRisk } from "../../src/lib/order-care/risk"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const COURIER = { courier_name: "Delhivery", awb: "dl1234567", tracking_url: "https://track.example.com/DL1234567" }

// Courier details and package tracking by hand (#91, lifecycles §2, §3).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let sent: Row[]
    let signUp: (phone: string) => Promise<Who>
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      codes = []
      sent = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        else sent.push(n)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(getContainer())
    })
    afterEach(() => jest.restoreAllMocks())

    const step = (pkg: string, body: Row) => api.post(`/admin/v1/packages/${pkg}/shipment/events`, body, admin)
    const detail = async (orderId: string, who: Who, pkg: string) => (await api.get(`/store/v1/orders/${orderId}`, who)).data.order.packages.find((p: Row) => p.order_id === pkg)

    it("ships a package with the courier's details, keeps Medusa in step and shows it to the shopper", async () => {
      const asha = await signUp("9811111111")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const pkg = group.allocations[0].order_id
      const other = group.allocations[1].order_id

      let panel = (await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment
      expect(panel).toMatchObject({ status: "placed", shipment: null, events: [], next_steps: ["picked_up"] })

      // Checked server-side: https link, AWB format, plain text, no extra fields; steps before shipping refused.
      for (const bad of [{ ...COURIER, tracking_url: "http://track.example.com/x" }, { ...COURIER, awb: "12" }, { ...COURIER, courier_name: "<script>x</script>" }, { ...COURIER, package_status: "delivered" }, { courier_name: "Delhivery" }]) {
        expect((await api.post(`/admin/v1/packages/${pkg}/shipment`, bad, admin).catch(fail)).status).toBe(400)
      }
      expect((await step(pkg, { step: "delivered" }).catch(fail)).status).toBe(400)
      // Admin only; a checkout record or nonsense id is a 404.
      expect((await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, asha).catch(fail)).status).toBe(401)
      expect((await api.get(`/admin/v1/packages/${orderId}/shipment`, admin).catch(fail)).status).toBe(404)
      expect((await api.get(`/admin/v1/packages/order_nope/shipment`, admin).catch(fail)).status).toBe(404)

      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      panel = (await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment
      expect(panel).toMatchObject({ status: "shipped", shipment: { courier_name: "Delhivery", awb: "DL1234567", provider: "manual", package_status: "shipped" }, next_steps: ["out_for_delivery", "lost", "damaged"] })
      expect(panel.events).toHaveLength(1)
      expect(panel.events[0]).toMatchObject({ event: "picked_up", raw_code: "picked_up", status_before: "placed", status_after: "shipped", actor_type: "admin" })
      // Shipping twice is refused.
      expect((await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin).catch(fail)).status).toBe(400)

      // Medusa has the fulfilment and shipment, with the courier label.
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data: rows } = await query.graph({ entity: "order", fields: ["id", "fulfillments.shipped_at", "fulfillments.labels.tracking_number"], filters: { id: pkg } })
      expect((rows[0] as Row).fulfillments).toHaveLength(1)
      expect((rows[0] as Row).fulfillments[0].shipped_at).toBeTruthy()
      expect((rows[0] as Row).fulfillments[0].labels[0].tracking_number).toBe("DL1234567")

      let p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "shipped", label: "Shipped", tracking: { number: "DL1234567", courier: "Delhivery", url: COURIER.tracking_url } })
      expect(p.cancel.option).toBe("none")
      // Shopper can't cancel a shipped package.
      expect((await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/cancel`, { reason: "changed_mind" }, asha).catch(fail)).status).toBe(400)
      // The other seller's package is untouched.
      expect((await detail(orderId, asha, other)).status).toBe("placed")

      await step(pkg, { step: "out_for_delivery" })
      p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "out_for_delivery", label: "Out for delivery" })
      expect(p.steps.map((s: Row) => s.key)).toEqual(["placed", "packed", "shipped", "out_for_delivery", "delivered"])
      expect((await api.get("/store/v1/orders?tab=in_progress", asha)).data.count).toBe(1)

      // Not allowed by lifecycles §2: rejected, nothing recorded.
      expect((await step(pkg, { step: "rto_delivered" }).catch(fail)).status).toBe(400)
      expect((await step(pkg, { step: "delivery_attempted" }).catch(fail)).status).toBe(400)
      expect((await step(pkg, { step: "out_for_delivery", ndr_reason: "not_home" }).catch(fail)).status).toBe(400)
      expect((await step(pkg, { step: "out_for_delivery", occurred_at: new Date(Date.now() + 3_600_000).toISOString() }).catch(fail)).status).toBe(400)

      await step(pkg, { step: "delivered" })
      p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "delivered", label: "Delivered", return_until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
      expect(p.return_option.can_return).toBe(true)
      const { data: after } = await query.graph({ entity: "order", fields: ["id", "fulfillments.delivered_at"], filters: { id: pkg } })
      expect((after[0] as Row).fulfillments[0].delivered_at).toBeTruthy()
      expect((await step(pkg, { step: "out_for_delivery" }).catch(fail)).status).toBe(400)
      panel = (await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment
      expect(panel.events.map((e: Row) => e.event)).toEqual(["delivered", "out_for_delivery", "picked_up"])
      expect(panel.next_steps).toEqual([])

      // Medusa's own shipped / delivered emails still go out (#46) for the shopper's confirmed email: none here, so nothing.
      expect(sent.filter((n) => /shopper-order-(shipped|delivered)/.test(n.template))).toEqual([])
    })

    it("records a failed delivery with its reason, a re-attempt, then RTO back to the seller", async () => {
      const asha = await signUp("9833333333")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Mundu"], asha, "cod")
      const pkg = group.allocations[0].order_id
      // Packed in Medusa first: shipping uses that fulfilment.
      await pack(getContainer(), pkg)
      expect((await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment.status).toBe("ready_to_ship")
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      await step(pkg, { step: "out_for_delivery" })
      await step(pkg, { step: "delivery_attempted", ndr_reason: "refused", note: "Refused at door" })
      let p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "delivery_failed", label: "Delivery attempt failed" })
      expect(p.steps.find((s: Row) => s.key === "delivery_failed").label).toBe("Delivery attempt failed · The parcel was refused")
      // The team's note is never shown to the shopper.
      expect(JSON.stringify(p)).not.toMatch(/Refused at door/)
      await step(pkg, { step: "out_for_delivery" })
      await step(pkg, { step: "delivery_attempted", ndr_reason: "refused" })
      await step(pkg, { step: "rto_initiated" })
      p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "rto", label: "Returning to seller" })
      expect((await step(pkg, { step: "delivered" }).catch(fail)).status).toBe(400)
      await step(pkg, { step: "rto_delivered" })
      p = await detail(orderId, asha, pkg)
      expect(p.status).toBe("rto_delivered")
      expect(p.steps.at(-1)).toMatchObject({ key: "rto_delivered", done: true })
      expect(p.steps.find((s: Row) => s.key === "delivery_failed").label).toMatch(/2 tries/)
      const panel = (await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment
      expect(panel.shipment).toMatchObject({ attempts: 2, ndr_reason: "refused", package_status: "rto_delivered" })
      // A refused COD parcel counts towards the shopper's return risk (#45).
      const customerId = (await getContainer().resolve(Modules.ORDER).retrieveOrder(pkg)).customer_id!
      expect((await returnRisk(getContainer(), customerId)).signals.refused_cod).toBe(1)
    })

    it("applies a repeated provider event once and marks lost packages", async () => {
      const asha = await signUp("9844444444")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      const at = new Date(Date.now() - 60_000).toISOString()
      const input = { order_id: pkg, event: "in_transit" as const, provider: "manual", raw_code: "IT", occurred_at: at, actor_type: "provider" as const, actor_id: null }
      const first = await recordShipmentEventWorkflow(getContainer()).run({ input })
      const again = await recordShipmentEventWorkflow(getContainer()).run({ input })
      expect(first.result).toMatchObject({ status: "shipped", moved: false, duplicate: false })
      expect(again.result).toMatchObject({ duplicate: true })
      const svc = getContainer().resolve(PACKAGE_TRACKING_MODULE) as any
      expect(await svc.listShipmentEvents({ order_id: pkg, event: "in_transit" })).toHaveLength(1)
      await step(pkg, { step: "lost" })
      const p = await detail(orderId, asha, pkg)
      expect(p).toMatchObject({ status: "lost_or_damaged", label: "We're sorting this out" })
      // Medusa's own "mark shipped / delivered" is refused on grouped orders.
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["fulfillments.id"], filters: { id: pkg } })
      const fid = (data[0] as Row).fulfillments[0].id
      expect((await api.post(`/admin/orders/${pkg}/fulfillments/${fid}/mark-as-delivered`, {}, admin).catch(fail)).status).toBe(400)
    })

    it("never ships a cancelled package, and two clicks at once ship it once", async () => {
      const asha = await signUp("9855555555")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const [a, b] = group.allocations.map((x) => x.order_id)
      await api.post(`/store/v1/orders/${orderId}/packages/${a}/cancel`, { reason: "changed_mind" }, asha)
      expect((await api.post(`/admin/v1/packages/${a}/shipment`, COURIER, admin).catch(fail)).status).toBe(400)
      expect((await api.get(`/admin/v1/packages/${a}/shipment`, admin)).data.shipment).toMatchObject({ status: "cancelled", next_steps: [] })

      const results = await Promise.all([1, 2].map(() => api.post(`/admin/v1/packages/${b}/shipment`, COURIER, admin).catch(fail)))
      expect(results.map((r) => r.status).sort()).toEqual([200, 400])
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["fulfillments.id", "fulfillments.canceled_at"], filters: { id: b } })
      expect(((data[0] as Row).fulfillments as Row[]).filter((f) => !f.canceled_at)).toHaveLength(1)
    })
  },
})
