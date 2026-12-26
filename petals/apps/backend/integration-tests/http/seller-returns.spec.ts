import sharp from "sharp"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { escalateUnansweredReturns } from "../../src/lib/order-care/return-moves"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/seller/v1/returns"

// The seller answers returns that blame the item; our team checks rejections and appeals (#127, lifecycles §6).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let kochi: Who
    let blr: Who
    let admin: Who
    let signUp: (phone: string) => Promise<Who>

    const sellerLogin = async (sellerId: string, email: string): Promise<Who> => {
      const container = getContainer()
      const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email, phone: "9847012345", seller_id: sellerId, status: "active", email_verified_at: new Date(), role: "owner" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
    }
    const care = () => getContainer().resolve(ORDER_CARE_MODULE) as any
    const move = (id: string, to: string, note?: string) => api.post(`/admin/v1/returns/${id}/status`, { to, ...(note ? { note } : {}) }, admin)
    const medusaReturns = async (pkg: string) => {
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["returns.status"], filters: { id: pkg } })
      return (data[0] as Row).returns.map((r: Row) => r.status).sort()
    }
    async function photo(who: Who) {
      const fd = new FormData()
      fd.append("file", new Blob([new Uint8Array(await sharp({ create: { width: 24, height: 24, channels: 3, background: "#c33" } }).png().toBuffer())]), "photo.png")
      return (await api.post("/store/v1/return-photos", fd, who)).data.photo.id as string
    }
    /** A delivered Mundu from the Kochi seller that the shopper says arrived damaged. */
    async function damaged(who: Who) {
      const container = getContainer()
      const { orderId, group } = await placeOrder(api, container, shop, ["Mundu"], who)
      const pkg = group.allocations[0].order_id as string
      await deliver(container, pkg)
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["items.id"], filters: { id: pkg } })
      const photos = [await photo(who), await photo(who)]
      const body = { items: [{ line_item_id: (data[0] as Row).items[0].id, quantity: 1, reason: "damaged", note: "A tear at the border.", photo_ids: photos }], pickup: { type: "delivery" } }
      const { data: created } = await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/returns`, body, who)
      return { orderId, pkg, photos, id: created.return.id as string, status: created.return.status as string }
    }
    const shopperSees = async (orderId: string, who: Who) => (await api.get(`/store/v1/orders/${orderId}`, who)).data.order.packages[0].return

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      kochi = await sellerLogin(shop.sellers.kochi, "anu@kochi.test")
      blr = await sellerLogin(shop.sellers.blr, "ravi@blr.test")
      admin = await adminHeaders(container)
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
    })
    afterEach(() => jest.restoreAllMocks())

    it("shows a damaged-item return only to its seller, without the shopper's details, and approves it once", async () => {
      const asha = await signUp("9811111111")
      const r = await damaged(asha)
      expect(r.status).toBe("requested")

      const { data: list } = await api.get(url, kochi)
      expect(list).toMatchObject({ count: 1, counts: { to_review: 1, in_progress: 0, closed: 0 }, returns: [{ id: r.id, order_number: expect.stringMatching(/\d/), items: [{ title: "Mundu", quantity: 1 }] }] })
      expect(new Date(list.returns[0].reply_by).getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000)
      const { data: one } = await api.get(`${url}/${r.id}`, kochi)
      expect(one.return).toMatchObject({ can_decide: true, items: [{ note: "A tear at the border." }], customer: { orders: 1, other_returns: 0, risk: "low" } })
      expect(one.return.items[0].photo_ids.sort()).toEqual([...r.photos].sort())
      expect(JSON.stringify(one)).not.toMatch(/9811111111|Church St|asha|upi|pickup_address|customer_id|risk_reasons/i)
      const pic = await api.get(`${url}/${r.id}/photos/${r.photos[0]}`, { ...kochi, responseType: "arraybuffer" })
      expect(pic.headers["content-type"]).toMatch(/image\/webp/)
      expect(pic.headers["cache-control"]).toMatch(/no-store/)

      // Another seller, a shopper and nobody: nothing.
      expect((await api.get(url, blr)).data.count).toBe(0)
      expect((await api.get(`${url}/${r.id}`, blr).catch(fail)).status).toBe(404)
      expect((await api.get(`${url}/${r.id}/photos/${r.photos[0]}`, blr).catch(fail)).status).toBe(404)
      expect((await api.post(`${url}/${r.id}/decision`, { decision: "approve" }, blr).catch(fail)).status).toBe(404)
      expect((await api.get(url, asha).catch(fail)).status).toBe(401)
      expect((await api.get(url).catch(fail)).status).toBe(401)
      expect((await api.get("/seller/v1/dashboard", kochi)).data.dashboard).toMatchObject({ returns: { to_review: 1 }, todos: expect.arrayContaining([expect.objectContaining({ kind: "returns" })]) })
      // The seller is told, without any shopper details.
      const read = () => getContainer().resolve(Modules.NOTIFICATION).listNotifications({ resource_id: shop.sellers.kochi, template: "seller-return-request" } as any, { select: ["data"] })
      for (let i = 0; i < 40 && !(await read()).length; i++) await new Promise((done) => setTimeout(done, 250))
      expect((await read()).map((n: any) => n.data.return_id)).toContain(r.id)

      expect((await api.post(`${url}/${r.id}/decision`, { decision: "approve" }, kochi)).data.return).toMatchObject({ status: "approved", can_decide: false, seller_decision: "approved" })
      expect((await api.post(`${url}/${r.id}/decision`, { decision: "reject", note: "Changed my mind about it." }, kochi).catch(fail)).status).toBe(400)
      expect(await shopperSees(r.orderId, asha)).toMatchObject({ status: "approved", note: null })
      expect(await medusaReturns(r.pkg)).toEqual(["requested"])
      expect((await api.get(`${url}?tab=in_progress`, kochi)).data.count).toBe(1)
    })

    it("sends a seller's rejection to our team, lets the shopper appeal once, and reopens the return when we allow it", async () => {
      const asha = await signUp("9822222222")
      const ravi = await signUp("9833333333")
      const r = await damaged(asha)
      expect((await api.post(`${url}/${r.id}/decision`, { decision: "reject" }, kochi).catch(fail)).status).toBe(400)
      const reason = "It was checked and packed without a tear."
      expect((await api.post(`${url}/${r.id}/decision`, { decision: "reject", note: reason }, kochi)).data.return).toMatchObject({ status: "team_review", seller_note: reason })
      // Nothing final yet: Medusa's return stays open, and the shopper can't appeal before our answer.
      expect(await medusaReturns(r.pkg)).toEqual(["requested"])
      expect(await shopperSees(r.orderId, asha)).toMatchObject({ status: "team_review", seller_rejected: true, note: reason, can_appeal: false })
      const appeal = (who: Who, note = "The tear was there when I opened the box.") => api.post(`/store/v1/returns/${r.id}/appeal`, { note }, who)
      expect((await appeal(asha).catch(fail)).status).toBe(400)

      expect((await api.get(`/admin/v1/returns/${r.id}`, admin)).data.return).toMatchObject({ seller_note: reason, moves: ["approved", "rejected"] })
      expect((await move(r.id, "closed", "No.").catch(fail)).status).toBe(400)
      await move(r.id, "rejected", "The photos don't show the tear.")
      expect(await medusaReturns(r.pkg)).toEqual(["canceled"])
      expect(await shopperSees(r.orderId, asha)).toMatchObject({ status: "rejected", note: "The photos don't show the tear.", can_appeal: true })

      expect((await appeal(ravi).catch(fail)).status).toBe(404)
      expect((await appeal(asha, "short").catch(fail)).status).toBe(400)
      expect((await appeal(asha)).data.return.status).toBe("team_review")
      expect((await appeal(asha).catch(fail)).status).toBe(400)
      expect((await api.get(`/admin/v1/returns/${r.id}`, admin)).data.return).toMatchObject({ appeal_note: "The tear was there when I opened the box.", moves: ["approved", "closed"] })
      expect((await move(r.id, "rejected", "Still no.").catch(fail)).status).toBe(400)

      // Allowed: a new Medusa return, and it goes on to a refund as usual.
      await move(r.id, "approved")
      expect(await medusaReturns(r.pkg)).toEqual(["canceled", "requested"])
      for (const to of ["pickup_scheduled", "picked_up", "received"]) await move(r.id, to)
      expect((await move(r.id, "accepted")).data.return).toMatchObject({ status: "refunded", refund: { status: "refunded" } })
      expect(await medusaReturns(r.pkg)).toEqual(["canceled", "received"])
      expect((await api.get(`${url}?tab=closed`, kochi)).data.returns[0]).toMatchObject({ id: r.id, status: "refunded" })
    })

    it("closes a return when the appeal is refused, and refuses a late appeal", async () => {
      const asha = await signUp("9844444444")
      const r = await damaged(asha)
      await move(r.id, "rejected", "The photos don't show damage.")
      const [saved] = await care().listReturnRequests({ id: r.id })
      const old = saved.history.map((h: Row) => ({ ...h, at: new Date(Date.now() - 8 * 86_400_000).toISOString() }))
      await care().updateReturnRequests({ id: r.id, history: old })
      const appeal = () => api.post(`/store/v1/returns/${r.id}/appeal`, { note: "Please look at the second photo." }, asha)
      expect((await appeal().catch(fail)).status).toBe(400)
      await care().updateReturnRequests({ id: r.id, history: saved.history })
      await appeal()
      await move(r.id, "closed", "We looked again: no damage in any photo.")
      expect(await shopperSees(r.orderId, asha)).toMatchObject({ status: "closed", note: "We looked again: no damage in any photo.", can_appeal: false })
      expect((await appeal().catch(fail)).status).toBe(400)
    })

    it("moves a return to our team when the seller doesn't answer in 24 hours", async () => {
      const container = getContainer()
      const asha = await signUp("9855555555")
      const r = await damaged(asha)
      expect(await escalateUnansweredReturns(container)).toEqual({ escalated: 0, failed: 0 })
      await care().updateReturnRequests({ id: r.id, reply_by: new Date(Date.now() - 1000) })
      // Too late even before the job runs.
      expect((await api.get(`${url}/${r.id}`, kochi)).data.return.can_decide).toBe(false)
      expect((await api.post(`${url}/${r.id}/decision`, { decision: "approve" }, kochi).catch(fail)).status).toBe(400)
      expect(await escalateUnansweredReturns(container)).toEqual({ escalated: 1, failed: 0 })
      expect(await escalateUnansweredReturns(container)).toEqual({ escalated: 0, failed: 0 })
      expect((await care().listReturnRequests({ id: r.id }))[0].history.at(-1)).toMatchObject({ status: "team_review", by: "system" })
      expect(await shopperSees(r.orderId, asha)).toMatchObject({ status: "team_review", note: null, seller_rejected: false })
    })
  },
})
