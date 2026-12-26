import sharp from "sharp"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { returnRisk } from "../../src/lib/order-care/risk"
import { codEligibility } from "../../src/lib/cod"
import { retryPackageRefunds } from "../../src/lib/order-care/refunds"
import { getPrivateStorage } from "../../src/lib/private-storage"
import { cleanReturnPhotos } from "../../src/jobs/clean-return-photos"
import { exportShopperData } from "../../src/lib/shopper-account"
import { careInProgress, eraseShopperCare } from "../../src/lib/order-care/privacy"

jest.setTimeout(5 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Returns (#183 screen data, #45 flow and risk; lifecycles §6, §7).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      const products = container.resolve(Modules.PRODUCT)
      const [skin] = await products.createProductCategories([{ name: "Skin care", handle: "skin-care", is_active: true }])
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["blr", "Dupatta", 800], ["blr", "Serum", 600, { categories: [{ id: skin.id }] }], ["kochi", "Mundu", 1500]])
      codes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    const options = (o: string, p: string, who: Who) => api.get(`/store/v1/orders/${o}/packages/${p}/return-options`, who)
    const request = (o: string, p: string, body: Row, who: Who) => api.post(`/store/v1/orders/${o}/packages/${p}/returns`, body, who)
    const move = (id: string, to: string, note?: string) => api.post(`/admin/v1/returns/${id}/status`, { to, ...(note ? { note } : {}) }, admin)
    const png = (c: string) => sharp({ create: { width: 24, height: 24, channels: 3, background: c } }).png().toBuffer()
    async function upload(who: Who, buf?: Buffer) {
      const fd = new FormData()
      fd.append("file", new Blob([new Uint8Array(buf ?? (await png("#c33")))]), "photo.png")
      return api.post("/store/v1/return-photos", fd, who)
    }
    const lineOf = async (orderId: string, title: string) => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["item_total", "items.id", "items.product_title", "items.total"], filters: { id: orderId } })
      const i = (data[0] as Row).items.find((x: Row) => x.product_title === title)
      return { id: i.id as string, total: Number(i.total) }
    }

    it("returns a delivered item: approved at once, moved by the team, refunded once to the original payment", async () => {
      const container = getContainer()
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree", "Dupatta"], asha)
      const pkg = group.allocations[0].order_id

      // Not delivered yet: nothing to return.
      let opts = (await options(orderId, pkg, asha)).data.return_options
      expect(opts).toMatchObject({ eligible: false, why_not: "Returns open once the package is delivered." })
      await deliver(container, pkg)
      opts = (await options(orderId, pkg, asha)).data.return_options
      expect(opts).toMatchObject({ eligible: true, refund_method: "original", photos_required: false, min_photos: 2, max_photos: 3 })
      expect(opts.return_until).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(opts.pickup.delivery).toMatchObject({ address_1: "2 Church St", postal_code: "560034" })
      expect(opts.reasons.find((r: Row) => r.code === "damaged").photos_required).toBe(true)
      expect((await options(orderId, pkg, ravi).catch(fail)).status).toBe(404)
      let detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail.return_option).toMatchObject({ can_return: true, return_until: opts.return_until })

      const saree = await lineOf(pkg, "Saree")
      const body = { items: [{ line_item_id: saree.id, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }
      // Someone else, a reason needing photos without them, more than bought, unknown fields: refused.
      expect((await request(orderId, pkg, body, ravi).catch(fail)).status).toBe(404)
      expect((await request(orderId, pkg, { ...body, items: [{ ...body.items[0], reason: "damaged" }] }, asha).catch(fail)).data.message).toMatch(/at least 2 photos/)
      expect((await request(orderId, pkg, { ...body, items: [{ ...body.items[0], quantity: 2 }] }, asha).catch(fail)).status).toBe(400)
      expect((await request(orderId, pkg, { ...body, refund_amount: 99999 }, asha).catch(fail)).status).toBe(400)

      const { data: created } = await request(orderId, pkg, body, asha)
      expect(created.return).toMatchObject({ status: "approved", label: "Return approved" })
      // Medusa's own return exists for the seller order.
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["returns.status"], filters: { id: pkg } })
      expect((rows[0] as Row).returns.map((r: Row) => r.status)).toEqual(["requested"])
      detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail).toMatchObject({ label: "Return approved", return: { status: "approved", can_cancel: true, items: [{ line_item_id: saree.id, quantity: 1, reason: "Too small" }] }, return_option: { can_return: false } })
      expect((await api.get("/store/v1/orders?tab=returns", asha)).data.count).toBe(1)
      // A second return while one is open: refused.
      expect((await request(orderId, pkg, { ...body, items: [{ line_item_id: (await lineOf(pkg, "Dupatta")).id, quantity: 1, reason: "too_big" }] }, asha).catch(fail)).status).toBe(400)

      // The team moves it step by step; skipping a step is refused.
      expect((await move(created.return.id, "received").catch(fail)).status).toBe(400)
      await move(created.return.id, "pickup_scheduled")
      await move(created.return.id, "picked_up")
      expect((await api.post(`/store/v1/returns/${created.return.id}/cancel`, {}, asha).catch(fail)).status).toBe(400)
      await move(created.return.id, "received")
      const { data: after } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["returns.status"], filters: { id: pkg } })
      expect((after[0] as Row).returns[0].status).toBe("received")
      expect(rzp.refunds).toEqual([])
      expect((await api.get(`/admin/v1/returns/${created.return.id}`, admin)).data.return.items[0].amount).toBeCloseTo(saree.total, 2)
      const accepted = await move(created.return.id, "accepted")
      expect(accepted.data.return).toMatchObject({ status: "refunded", refund: { status: "refunded" } })
      // The returned item's price only (not the delivery), once.
      expect(rzp.refunds).toEqual([Math.round(saree.total * 100)])
      expect((await move(created.return.id, "accepted").catch(fail)).status).toBe(400)
      detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail.return).toMatchObject({ status: "refunded", refund: { status: "refunded", amount: saree.total, method: "original" } })
      expect(detail.label).toBe("Refunded")

      // Admin list and detail; the risk flag and reasons on each return.
      const { data: list } = await api.get("/admin/v1/returns", admin)
      expect(list.returns[0]).toMatchObject({ id: created.return.id, risk_level: "low", status: "refunded" })
      const { data: one } = await api.get(`/admin/v1/returns/${created.return.id}`, admin)
      expect(one.return.history.map((h: Row) => h.status)).toEqual(["requested", "approved", "pickup_scheduled", "picked_up", "received", "accepted", "refunded"])
      expect(JSON.stringify(one.return)).not.toMatch(/upi_encrypted/)
      expect((await api.get("/admin/v1/returns", asha).catch(fail)).status).toBe(401)
    })

    it("refuses items that can't be returned and returns after the window closes", async () => {
      const container = getContainer()
      const asha = await signUp("9833333333")
      const { orderId, group } = await placeOrder(api, container, shop, ["Serum", "Dupatta"], asha)
      const pkg = group.allocations[0].order_id
      const fulfilment = await deliver(container, pkg)
      const serum = await lineOf(pkg, "Serum")
      const dupatta = await lineOf(pkg, "Dupatta")
      const opts = (await options(orderId, pkg, asha)).data.return_options
      expect(opts.items.find((i: Row) => i.id === serum.id)).toMatchObject({ returnable: false, why: "hygiene" })
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail.items.find((i: Row) => i.id === serum.id)).toMatchObject({ returnable: false, not_returnable_reason: "hygiene" })
      const res = await request(orderId, pkg, { items: [{ line_item_id: serum.id, quantity: 1, reason: "damaged", photo_ids: [] }], pickup: { type: "delivery" } }, asha).catch(fail)
      expect(res.status).toBe(400)
      expect(res.data.message).toMatch(/hygiene/)

      // Curation says not returnable.
      await api.post(`/admin/v1/products/${shop.productIds.Dupatta}/curation`, { returnable: false }, admin)
      expect((await options(orderId, pkg, asha)).data.return_options).toMatchObject({ eligible: false, why_not: "Nothing in this package can be returned." })
      await api.post(`/admin/v1/products/${shop.productIds.Dupatta}/curation`, { returnable: true }, admin)

      // Window closed: delivered long ago.
      await container.resolve(Modules.FULFILLMENT).updateFulfillment(fulfilment, { delivered_at: new Date(Date.now() - 30 * 86_400_000) })
      expect((await options(orderId, pkg, asha)).data.return_options).toMatchObject({ eligible: false, why_not: "The return window for this package has closed." })
      expect((await request(orderId, pkg, { items: [{ line_item_id: dupatta.id, quantity: 1, reason: "too_big" }], pickup: { type: "delivery" } }, asha).catch(fail)).status).toBe(400)
    })

    it("takes photos privately, refunds a COD return to the shopper's UPI ID through ops, and lets the shopper cancel before pickup", async () => {
      const container = getContainer()
      const asha = await signUp("9844444444")
      const ravi = await signUp("9855555555")
      const { orderId, group } = await placeOrder(api, container, shop, ["Mundu"], asha, "cod")
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const mundu = await lineOf(pkg, "Mundu")
      expect((await options(orderId, pkg, asha)).data.return_options.refund_method).toBe("upi")

      // Photos: not an image refused; stored re-encoded and encrypted; only the owner can see them.
      expect((await upload(asha, Buffer.from("not an image")).catch(fail)).status).toBe(400)
      const p1 = (await upload(asha)).data.photo.id
      const p2 = (await upload(asha, await png("#33c"))).data.photo.id
      const theirs = (await upload(ravi)).data.photo.id
      const view = await api.get(`/store/v1/return-photos/${p1}`, { ...asha, responseType: "arraybuffer" })
      expect(view.headers["content-type"]).toMatch(/image\/webp/)
      expect((await api.get(`/store/v1/return-photos/${p1}`, ravi).catch(fail)).status).toBe(404)

      // A saved address of someone else, a bad or missing UPI ID, or another shopper's photo: refused.
      const base = { items: [{ line_item_id: mundu.id, quantity: 1, reason: "damaged", photo_ids: [p1, p2] }], pickup: { type: "delivery" } }
      expect((await request(orderId, pkg, base, asha).catch(fail)).data.message).toMatch(/UPI ID/)
      expect((await request(orderId, pkg, { ...base, upi_id: "not-a-upi" }, asha).catch(fail)).data.message).toMatch(/name@bank/)
      expect((await request(orderId, pkg, { ...base, upi_id: "asha@okicici", items: [{ ...base.items[0], photo_ids: [p1, theirs] }] }, asha).catch(fail)).status).toBe(400)
      expect((await request(orderId, pkg, { ...base, upi_id: "asha@okicici", pickup: { type: "saved", address_id: "cuaddr_nope" } }, asha).catch(fail)).status).toBe(400)

      // Cancelled before pickup: Medusa's return too; the shopper can ask again.
      const first = (await request(orderId, pkg, { ...base, upi_id: "asha@okicici" }, asha)).data.return
      expect((await api.post(`/store/v1/returns/${first.id}/cancel`, {}, ravi).catch(fail)).status).toBe(404)
      expect((await api.post(`/store/v1/returns/${first.id}/cancel`, {}, asha)).data.return.status).toBe("cancelled")
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["returns.status"], filters: { id: pkg } })
      expect((rows[0] as Row).returns.map((r: Row) => r.status)).toEqual(["canceled"])
      // The photos are used: upload fresh ones.
      const p3 = (await upload(asha)).data.photo.id
      const p4 = (await upload(asha)).data.photo.id
      const second = (await request(orderId, pkg, { ...base, upi_id: "Asha@OKICICI", items: [{ ...base.items[0], photo_ids: [p3, p4] }] }, asha)).data.return
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail.return).toMatchObject({ refund_method: "upi", upi_last4: "icici".slice(-4) })
      expect(JSON.stringify(detail)).not.toMatch(/okicici/i)

      // Damaged: the seller answers first (#127); our team can answer for them.
      expect(second.status).toBe("requested")
      for (const to of ["approved", "pickup_scheduled", "picked_up", "received"]) await move(second.id, to)
      const accepted = (await move(second.id, "accepted")).data.return
      expect(accepted).toMatchObject({ status: "accepted", refund: { status: "pending_payout" } })
      expect(rzp.refunds).toEqual([])
      const { data: one } = await api.get(`/admin/v1/returns/${second.id}`, admin)
      expect(one.return.items[0].photo_ids.sort()).toEqual([p3, p4].sort())
      const photo = await api.get(`/admin/v1/returns/${second.id}/photos/${p3}`, { ...admin, responseType: "arraybuffer" })
      expect(photo.status).toBe(200)
      // Ops sees the full UPI ID only while the payout waits, then marks it paid.
      const refundId = one.return.refund.id
      expect((await api.get(`/admin/v1/package-refunds/${refundId}/upi`, admin)).data.upi_id).toBe("asha@okicici")
      expect((await api.post(`/admin/v1/package-refunds/${refundId}/paid`, {}, admin).catch(fail)).status).toBe(400)
      await api.post(`/admin/v1/package-refunds/${refundId}/paid`, { reference: "UTR123456" }, admin)
      expect((await api.get(`/admin/v1/returns/${second.id}`, admin)).data.return.status).toBe("refunded")
      expect((await api.get(`/admin/v1/package-refunds/${refundId}/upi`, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/package-refunds/${refundId}/paid`, { reference: "UTR999" }, admin).catch(fail)).status).toBe(400)

      // Medusa's own store return route is closed (it skips every rule).
      expect((await api.post("/store/returns", { order_id: pkg, items: [{ id: mundu.id, quantity: 1 }] }, asha).catch(fail)).status).toBe(400)

      // In the data download without the UPI ID; erasure removes address, UPI and photos, keeps the money record.
      const customerId = ((await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["customer_id"], filters: { id: pkg } })).data[0] as Row).customer_id as string
      const data = await exportShopperData(container, customerId)
      expect(data.returns.length).toBe(2)
      expect(JSON.stringify(data)).not.toMatch(/okicici/i)
      // The order itself is still open in Medusa, so the account erasure waits for it; our part on its own:
      expect(await careInProgress(container, customerId)).toBe(false)
      // A file that can't be deleted keeps its row and fails the step, so the erasure is retried.
      const real = getPrivateStorage()
      let failOnce = true
      const flaky = { put: real.put.bind(real), get: real.get.bind(real), delete: async (key: string) => { if (failOnce) { failOnce = false; throw new Error("storage down") } return real.delete(key) } }
      await expect(eraseShopperCare(container, customerId, flaky)).rejects.toThrow(/couldn't be deleted yet/)
      expect(await (container.resolve(ORDER_CARE_MODULE) as any).listReturnPhotos({ id: [p1, p2, p3, p4] })).toHaveLength(1)
      await eraseShopperCare(container, customerId, flaky)
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const [kept] = await care.listReturnRequests({ id: second.id })
      expect(kept).toMatchObject({ customer_id: null, pickup_address: null, upi_encrypted: null, status: "refunded" })
      expect(await care.listReturnPhotos({ id: [p1, p2, p3, p4] })).toEqual([])
    })

    it("sends returns from risky accounts to team review with photos, and stops COD for high risk", async () => {
      const container = getContainer()
      const asha = await signUp("9866666666")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree", "Dupatta"], asha)
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const customerId = ((await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["customer_id"], filters: { id: pkg } })).data[0] as Row).customer_id as string
      // Two earlier returns in 90 days + a new account: medium.
      const past = (n: number) => care.createReturnRequests(Array.from({ length: n }, () => ({ order_id: "order_x", order_group_id: "ogrp_x", customer_id: customerId, status: "refunded", refund_method: "original", risk_level: "low", items: [{ line_item_id: "ordli_x", quantity: 1, reason: "too_big", amount: 10 }] })))
      await past(2)
      const medium = await returnRisk(container, customerId)
      expect(medium.level).toBe("medium")
      expect(medium.reasons.join(" ")).toMatch(/2 returns in the last 90 days/)
      expect((await options(orderId, pkg, asha)).data.return_options.photos_required).toBe(true)
      const saree = await lineOf(pkg, "Saree")
      const body = { items: [{ line_item_id: saree.id, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }
      expect((await request(orderId, pkg, body, asha).catch(fail)).data.message).toMatch(/at least 2 photos/)
      const ph = [(await upload(asha)).data.photo.id, (await upload(asha)).data.photo.id]
      const r = (await request(orderId, pkg, { ...body, items: [{ ...body.items[0], photo_ids: ph }] }, asha)).data.return
      expect(r).toMatchObject({ status: "team_review", label: "We're reviewing your return" })
      // The team sees why; rejecting needs a reason the shopper sees.
      const { data: list } = await api.get("/admin/v1/returns?risk=medium", admin)
      expect(list.returns[0]).toMatchObject({ id: r.id, risk_level: "medium", risk_reasons: expect.arrayContaining([expect.stringMatching(/returns in the last 90 days/)]) })
      expect((await move(r.id, "rejected").catch(fail)).status).toBe(400)
      await move(r.id, "rejected", "The photos show the item was worn.")
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(detail.return).toMatchObject({ status: "rejected", label: "Return not accepted", note: "The photos show the item was worn." })

      // Many returns: high risk, shown on the customer in admin, and no COD.
      await past(4)
      const { data: risk } = await api.get(`/admin/v1/customers/${customerId}/return-risk`, admin)
      expect(risk.risk.level).toBe("high")
      const { data: cart } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, asha)
      const cod = await codEligibility(container, cart.cart.id, true)
      expect(cod.reasons.map((x) => x.code)).toContain("account")
    })

    it("refunds an accepted return exactly once when the provider's answer timed out, and completes it on the retry", async () => {
      const container = getContainer()
      const asha = await signUp("9877777777")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const saree = await lineOf(pkg, "Saree")
      const r = (await request(orderId, pkg, { items: [{ line_item_id: saree.id, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }, asha)).data.return
      for (const to of ["pickup_scheduled", "picked_up", "received"]) await move(r.id, to)
      rzp.timeoutAfterRefund = 1
      const accepted = (await move(r.id, "accepted")).data.return
      expect(accepted).toMatchObject({ status: "accepted", refund: { status: "failed" } })
      expect(rzp.refunds).toHaveLength(1)
      // The retry finds Razorpay's refund by its receipt instead of sending another.
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 1, failed: 0 })
      expect(rzp.refunds).toEqual([Math.round(saree.total * 100)])
      expect((await api.get(`/admin/v1/returns/${r.id}`, admin)).data.return.status).toBe("refunded")
      // Cancelling the package now is refused (it was delivered), so no second refund either way.
      expect((await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/cancel`, { reason: "changed_mind" }, asha).catch(fail)).status).toBe(400)
      expect(rzp.refunds).toHaveLength(1)
    })

    it("cleans up photos never sent with a return, keeping any whose file couldn't be deleted for the next run", async () => {
      const container = getContainer()
      const asha = await signUp("9888888888")
      const a = (await upload(asha)).data.photo.id
      const b = (await upload(asha)).data.photo.id
      const care = container.resolve(ORDER_CARE_MODULE) as any
      // Not a day old yet: kept.
      expect(await cleanReturnPhotos(container)).toEqual({ deleted: 0, failed: 0 })
      const real = getPrivateStorage()
      let failOnce = true
      const flaky = { put: real.put.bind(real), get: real.get.bind(real), delete: async (key: string) => { if (failOnce) { failOnce = false; throw new Error("storage down") } return real.delete(key) } }
      const later = new Date(Date.now() + 2 * 86_400_000)
      expect(await cleanReturnPhotos(container, { now: later, storage: flaky })).toEqual({ deleted: 1, failed: 1 })
      expect(await care.listReturnPhotos({ id: [a, b] })).toHaveLength(1)
      expect(await cleanReturnPhotos(container, { now: later, storage: flaky })).toEqual({ deleted: 1, failed: 0 })
      expect(await care.listReturnPhotos({ id: [a, b] })).toEqual([])
    })

    it("completes a return with nothing due, and keeps one with money due but nothing left as accepted with a failed refund", async () => {
      const container = getContainer()
      const asha = await signUp("9899999999")
      const care = container.resolve(ORDER_CARE_MODULE) as any
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree", "Dupatta"], asha)
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const take = async (title: string) => {
        const line = await lineOf(pkg, title)
        const r = (await request(orderId, pkg, { items: [{ line_item_id: line.id, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }, asha)).data.return
        for (const to of ["pickup_scheduled", "picked_up", "received"]) await move(r.id, to)
        return r.id as string
      }
      // Nothing due (a fully discounted item): refunded with no money moved.
      const free = await take("Saree")
      const [item] = await care.listReturnItems({ return_request_id: free })
      await care.updateReturnItems({ id: item.id, amount: 0 })
      expect((await move(free, "accepted")).data.return).toMatchObject({ status: "refunded", refund: null })
      expect(rzp.refunds).toEqual([])

      // Money due, but the package's share is already used up: stays accepted, failed refund for the team, never "Refunded".
      await care.createPackageRefunds({ order_id: pkg, order_group_id: group.id, kind: "cancellation", source_id: "pcan_test", method: "original", amount: Number(group.allocations[0].amount), currency_code: "inr", status: "refunded" })
      const due = await take("Dupatta")
      const accepted = (await move(due, "accepted")).data.return
      expect(accepted).toMatchObject({ status: "accepted", refund: { status: "failed", error: expect.stringMatching(/nothing is left to refund/) } })
      expect(rzp.refunds).toEqual([])
      const view = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(view.return).toMatchObject({ status: "accepted", label: "Refund on the way" })
      // The job doesn't keep retrying it; it waits for a person.
      expect(await retryPackageRefunds(container)).toEqual({ refunded: 0, failed: 0 })
      expect((await api.get(`/admin/v1/returns/${due}`, admin)).data.return.status).toBe("accepted")
    })
  },
})
