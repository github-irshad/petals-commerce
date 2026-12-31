import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { encrypt, last4, lookupHash } from "../../src/lib/sensitive-data"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ensureListing, moveListingWorkflow } from "../../src/workflows/product-listing"
import { PRODUCT_APPROVAL_MODULE } from "../../src/modules/product-approval"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const PASSWORD = "weaver-loom-2026"
const DAY = 24 * 60 * 60_000

// Seller settings: bank, business, pickup, password and closing the account (#131).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let sent: Row[]
    let owner: Who
    let staff: Who
    let other: Who
    let admin: Who
    const base = "/seller/v1/settings"
    const bank = { account_holder: "Kochi Craft", account_number: "998877665544", confirm_account_number: "998877665544", ifsc: "SBIN0001234", current_password: PASSWORD }
    const sellersOf = () => getContainer().resolve(SELLER_MODULE) as any
    const account = async (who = owner) => (await api.get(`${base}/account`, who)).data.account as Row
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 40 && !check(); i++) await new Promise((r) => setTimeout(r, 100))
      return check()
    }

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
      const signIn = async (seller_id: string, email: string, role: "owner" | "staff"): Promise<Who> => {
        const user = await sellersOf().createSellerUsers({ email, seller_id, role, status: "active", email_verified_at: new Date() })
        const auth = container.resolve(Modules.AUTH)
        const { authIdentity } = await auth.register("emailpass", { url: "", headers: {}, query: {}, protocol: "https", body: { email, password: PASSWORD } })
        await auth.updateAuthIdentities({ id: authIdentity!.id, app_metadata: { [`${SELLER_ACTOR}_id`]: user.id } })
        const { data } = await api.post("/auth/seller_user/emailpass", { email, password: PASSWORD })
        return { headers: { authorization: `Bearer ${data.token}` } }
      }
      owner = await signIn(shop.sellers.kochi, "owner@kochi.test", "owner")
      staff = await signIn(shop.sellers.kochi, "staff@kochi.test", "staff")
      other = await signIn(shop.sellers.blr, "owner@blr.test", "owner")
      admin = await adminHeaders(container)
      const gstin = "32ABCDE1234F1Z5"
      await sellersOf().updateSellers({ id: shop.sellers.kochi, legal_name: "Kochi Craft LLP", gstin_encrypted: encrypt(gstin), gstin_hash: lookupHash(gstin), gstin_last4: last4(gstin), pan_encrypted: encrypt("ABCDE1234F"), pan_hash: lookupHash("ABCDE1234F"), pan_last4: "234F", notification_channels: { channels: ["whatsapp"] } })
      await sellersOf().createSellerBankAccounts({ seller_id: shop.sellers.kochi, account_holder: "Kochi Craft", account_number_encrypted: encrypt("111122223333"), account_number_hash: lookupHash("111122223333"), account_last4: "3333", ifsc: "SBIN0001234" })
    })
    afterEach(() => jest.restoreAllMocks())

    it("holds payouts for 24 hours on a bank change and uses the new account only once our team approves", async () => {
      expect((await api.post(`${base}/bank`, bank, staff).catch(fail)).status).toBe(403)
      expect((await api.post(`${base}/bank`, bank).catch(fail)).status).toBe(401)
      expect((await api.post(`${base}/bank`, { ...bank, current_password: "wrong-password-1" }, owner).catch(fail)).data.message).toBe("That password isn't right.")
      expect((await api.post(`${base}/bank`, { ...bank, account_number: "111122223333", confirm_account_number: "111122223333" }, owner).catch(fail)).status).toBe(400)
      expect((await account()).payouts).toEqual({ on_hold: false, held_until: null })

      const asked = (await api.post(`${base}/bank`, bank, owner)).data.account
      expect(asked.bank.account_last4).toBe("3333")
      expect(asked.changes).toEqual([expect.objectContaining({ kind: "bank", status: "pending", details: { account_holder: "Kochi Craft", account_last4: "5544", ifsc: "SBIN0001234" } })])
      const held = new Date(asked.payouts.held_until).getTime() - Date.now()
      expect(asked.payouts.on_hold && held > DAY - 60_000 && held <= DAY).toBe(true)
      expect(JSON.stringify(asked)).not.toContain("998877665544")
      // The owner's email is told even though they chose WhatsApp only.
      expect(await until(() => sent.some((n) => n.template === "seller-change-requested" && n.channel === "email" && n.to === "owner@kochi.test"))).toBe(true)
      expect((await api.post(`${base}/bank`, bank, owner).catch(fail)).status).toBe(400)

      const id = asked.changes[0].id
      expect((await api.post(`${base}/changes/${id}/cancel`, {}, other).catch(fail)).status).toBe(404)
      expect((await api.get(`/admin/v1/seller-changes`, owner).catch(fail)).status).toBe(401)
      const list = (await api.get(`/admin/v1/seller-changes`, admin)).data
      expect(list).toMatchObject({ count: 1, changes: [{ id, kind: "bank", seller: { id: shop.sellers.kochi } }] })
      expect(JSON.stringify(list)).not.toContain("998877665544")
      expect((await api.get(`/admin/v1/seller-changes/${id}`, admin)).data.change).toMatchObject({ current: { account_number: "111122223333" }, asked: { account_number: "998877665544" }, owner: { email: "owner@kochi.test" } })

      expect((await api.post(`/admin/v1/seller-changes/${id}/decision`, { action: "reject" }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/seller-changes/${id}/decision`, { action: "approve" }, admin)).data.change.status).toBe("approved")
      expect((await api.post(`/admin/v1/seller-changes/${id}/decision`, { action: "approve" }, admin).catch(fail)).status).toBe(400)
      const after = await account()
      expect(after.bank.account_last4).toBe("5544")
      expect(after.payouts.on_hold).toBe(true)
      const active = await sellersOf().listSellerBankAccounts({ seller_id: shop.sellers.kochi, is_active: true })
      expect(active).toHaveLength(1)
      expect(await sellersOf().listSellerChecks({ seller_id: shop.sellers.kochi, type: "bank_account", subject_id: active[0].id, status: "verified" })).toHaveLength(1)
      expect((await account(other)).changes).toEqual([])
    })

    it("keeps business details until approved, and refuses another PAN", async () => {
      const business = { legal_name: "Kochi Craft Private Limited", display_name: "Kochi Craft", city: "Aluva" }
      expect((await api.post(`${base}/business`, { ...business, gstin: "32ZZZPE1234F1Z5" }, owner).catch(fail)).data.message).toMatch(/different PAN/)
      expect((await api.post(`${base}/business`, { ...business, state: "KA" }, owner).catch(fail)).status).toBe(400)
      const asked = (await api.post(`${base}/business`, { ...business, gstin: "29ABCDE1234F1Z1" }, owner)).data.account
      expect(asked.business).toMatchObject({ legal_name: "Kochi Craft LLP", state: "KL" })
      expect(asked.changes[0].details).toEqual({ ...business, state: "KA", gstin_last4: "F1Z1" })
      expect(asked.payouts.on_hold).toBe(false)

      // Refused: nothing changes and the seller sees why.
      const refuse = await api.post(`/admin/v1/seller-changes/${asked.changes[0].id}/decision`, { action: "reject", note: "The GST portal shows another name." }, admin)
      expect(refuse.data.change.status).toBe("rejected")
      expect(await account()).toMatchObject({ business: { state: "KL" }, changes: [{ status: "rejected", decision_note: "The GST portal shows another name." }] })

      const again = (await api.post(`${base}/business`, { ...business, gstin: "29ABCDE1234F1Z1" }, owner)).data.account
      await api.post(`/admin/v1/seller-changes/${again.changes[0].id}/decision`, { action: "approve" }, admin)
      expect((await account()).business).toMatchObject({ ...business, state: "KA", gstin_last4: "F1Z1" })
    })

    it("changes the pickup address at once and keeps the old one for invoices", async () => {
      const pickup = { contact_name: "Ravi", phone: "9811111111", address_1: "9 New Road", address_2: null, landmark: null, city: "Aluva", state: "KL", pincode: "683101" }
      expect((await api.post(`${base}/pickup-address`, { pickup, current_password: PASSWORD }, staff).catch(fail)).status).toBe(403)
      expect((await api.post(`${base}/pickup-address`, { pickup }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(`${base}/pickup-address`, { pickup, current_password: "nope-nope-1234" }, owner).catch(fail)).data.message).toMatch(/password isn't right/)
      expect((await api.post(`${base}/pickup-address`, { pickup: { ...pickup, pincode: "1" }, current_password: PASSWORD }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(`${base}/pickup-address`, { pickup, current_password: PASSWORD }, owner)).data.account.pickup_address).toEqual(pickup)
      await api.post(`${base}/pickup-address`, { pickup: { ...pickup, address_1: "10 New Road" }, current_password: PASSWORD }, owner)
      const rows: Row[] = await sellersOf().listSellerAddresses({ seller_id: shop.sellers.kochi })
      expect(rows.map((r) => [r.type, r.address_1]).sort()).toEqual([["pickup", "10 New Road"], ["registered", "1 Road"]])
      expect(await sellersOf().listSellerAddresses({ seller_id: shop.sellers.blr })).toHaveLength(1)
    })

    it("shows shoppers the seller's public details, and lets the owner change some of them (#281)", async () => {
      const details = { contact: { name: "Meera", phone: "9847012345", email: "care@kochicraft.in" }, website: "www.kochicraft.in", msme_number: "UDYAM-KL-01-0012345" }
      const url = `${base}/public-details`
      expect((await api.post(url, details).catch(fail)).status).toBe(401)
      expect((await api.post(url, details, staff).catch(fail)).status).toBe(403)
      expect((await api.post(url, { ...details, website: "javascript:alert(1)" }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(url, { ...details, legal_name: "Someone Else" }, owner).catch(fail)).status).toBe(400)
      const shown = { legal_name: "Kochi Craft LLP", business_type: null, address: "1 Road, x 682001, Kerala", contact: details.contact, website: "https://www.kochicraft.in", gstin: "32ABCDE1234F1Z5", msme_number: "UDYAM-KL-01-0012345" }
      expect((await api.post(url, details, owner)).data.account.public_details).toEqual({ name: "kochi-craft", ...shown })
      expect((await account(other)).public_details).toMatchObject({ contact: null, website: null })

      const page = (await api.get(`/store/v1/products/${shop.productIds.Mundu}/curation`, shop.store)).data
      expect(page.seller).toEqual({ name: "kochi-craft", city: "Kochi", away_until: null, details: shown })
      // Nothing else about the seller: no last 4s, hashes, bank account, owner's email or pickup contact.
      expect(JSON.stringify(page)).not.toMatch(/last4|_hash|_encrypted|3333|owner@kochi|919800000000/)

      const who = await shopper(api, shop.store, codes)("9800000041")
      const placed = await placeOrder(api, getContainer(), shop, ["Mundu"], who)
      const order = (await api.get(`/store/v1/orders/${placed.orderId}`, who)).data.order
      expect(order.packages[0].seller_details).toEqual(shown)
    })

    it("keeps the contact details a seller replaces, and still matches a repeat account on them (EC-305)", async () => {
      const url = `${base}/public-details`
      const first = { contact: { name: "Meera", phone: "9847012345", email: "care@kochicraft.in" }, website: null, msme_number: null }
      const second = { contact: { name: "Someone", phone: "9000000009", email: "throwaway@mail.test" }, website: null, msme_number: null }
      const kochi = shop.sellers.kochi
      await api.post(url, first, owner)
      await api.post(url, first, owner) // Nothing changed: no row.
      await api.post(url, second, owner)
      const seen = (await api.get(`/admin/v1/sellers/${kochi}/verification`, admin)).data.contact_changes as Row[]
      expect(seen).toMatchObject([{ before: first, after: second }, { before: { contact: null }, after: first }])
      const [user] = await sellersOf().listSellerUsers({ email: "owner@kochi.test" })
      expect(seen.every((c) => c.changed_by === user.id && c.changed_at)).toBe(true)
      expect((await api.get(`/admin/v1/sellers/${shop.sellers.blr}/verification`, admin)).data.contact_changes).toEqual([])

      // Suspended after the swap: a new account with the first phone and inbox is still flagged.
      await sellersOf().updateSellers({ id: kochi, status: "suspended" })
      await api.post(url, { ...first, contact: { name: "New", phone: "9847012345", email: "Care+new@kochicraft.in" } }, other)
      const { repeat_account } = (await api.get(`/admin/v1/sellers/${shop.sellers.blr}/verification`, admin)).data
      expect(repeat_account).toMatchObject([{ seller_id: kochi, status: "suspended", on: ["phone", "email"] }])
    })

    it("puts the old details back when a later step fails (EC-305)", async () => {
      const service = sellersOf()
      const spy = jest.spyOn(Object.getPrototypeOf(service), "updateSellers").mockRejectedValueOnce(new Error("database down"))
      const details = { contact: { name: "Meera", phone: "9847012345", email: "care@kochicraft.in" }, website: null, msme_number: null }
      expect((await api.post(`${base}/public-details`, details, owner).catch(fail)).status).toBe(500)
      spy.mockRestore()
      expect(await service.listSellerContactChanges({ seller_id: shop.sellers.kochi })).toEqual([])
      expect((await account()).public_details.contact).toBeNull()
    })

    it("changes the password only with the current one", async () => {
      const next = "new-weaver-pass-77"
      expect((await api.post(`${base}/password`, { current_password: "nope-nope-1234", new_password: next }, owner).catch(fail)).status).toBe(400)
      expect((await api.post(`${base}/password`, { current_password: PASSWORD, new_password: "short1" }, owner).catch(fail)).data.message).toMatch(/at least 12/)
      const second = { headers: { authorization: `Bearer ${(await api.post("/auth/seller_user/emailpass", { email: "owner@kochi.test", password: PASSWORD })).data.token}` } }
      expect((await account(second)).login.role).toBe("owner")
      const changed = (await api.post(`${base}/password`, { current_password: PASSWORD, new_password: next }, owner)).data
      expect(changed).toEqual({ changed: true, token: expect.any(String) })
      // Every older session is over, also for a refresh; the browser that changed it goes on.
      for (const old of [owner, second]) {
        expect((await api.get(`${base}/account`, old).catch(fail)).status).toBe(401)
        expect((await api.post("/auth/token/refresh", {}, old).catch(fail)).status).toBe(401)
      }
      const now = { headers: { authorization: `Bearer ${changed.token}` } }
      expect((await account(now)).login.role).toBe("owner")
      expect((await api.post("/auth/token/refresh", {}, now)).status).toBe(200)
      expect((await account(staff)).login.role).toBe("staff")
      expect((await api.post("/auth/seller_user/emailpass", { email: "owner@kochi.test", password: PASSWORD }).catch(fail)).status).toBe(401)
      const { data } = await api.post("/auth/seller_user/emailpass", { email: "owner@kochi.test", password: next })
      expect((await account({ headers: { authorization: `Bearer ${data.token}` } })).login.email).toBe("owner@kochi.test")
      expect(await until(() => sent.some((n) => n.template === "seller-account-notice" && n.channel === "email"))).toBe(true)
    })

    it("ends every session when the password is reset by email link", async () => {
      const bus = getContainer().resolve(Modules.EVENT_BUS)
      let link = ""
      const emit = bus.emit.bind(bus)
      const seen = (e: any) => { for (const x of [e].flat()) if (x?.name === "auth.password_reset") link = x.data.token }
      jest.spyOn(bus, "emit").mockImplementation(async (e: any, o: any) => { seen(e); return emit(e, o) })
      await api.post("/auth/seller_user/emailpass/reset-password", { identifier: "owner@kochi.test" })
      expect(await until(() => !!link)).toBe(true)
      const next = "reset-weaver-pass-88"
      const reset = await api.post("/auth/seller_user/emailpass/update", { password: next }, { headers: { authorization: `Bearer ${link}` } })
      expect(reset.data).toEqual({ success: true })
      expect((await api.get(`${base}/account`, owner).catch(fail)).status).toBe(401)
      const { data } = await api.post("/auth/seller_user/emailpass", { email: "owner@kochi.test", password: next })
      expect((await account({ headers: { authorization: `Bearer ${data.token}` } })).login.role).toBe("owner")
    })

    it("closes the account only when nothing is open, and keeps the records", async () => {
      const container = getContainer()
      const close = (who = owner) => api.post(`${base}/close`, { current_password: PASSWORD, reason: "Retiring" }, who)
      const asha = await shopper(api, shop.store, codes)("9811111111")
      const { group } = await placeOrder(api, container, shop, ["Mundu"], asha)
      expect((await account()).closing_blockers).toEqual([{ kind: "orders", count: 1, text: "1 order not delivered yet" }])
      expect((await close().catch(fail)).data.message).toMatch(/1 order not delivered yet/)
      const orderId = group.allocations[0].order_id
      await deliver(container, orderId)
      expect((await account()).closing_blockers).toEqual([expect.objectContaining({ kind: "return_windows", count: 1 })])
      // The return window passes.
      await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`update fulfillment set delivered_at = now() - interval '60 days' where delivered_at is not null`)
      expect((await account()).closing_blockers).toEqual([])
      expect((await close(staff).catch(fail)).status).toBe(403)

      const approval = container.resolve(PRODUCT_APPROVAL_MODULE) as any
      const listing = await ensureListing(container as never, shop.productIds.Mundu)
      await approval.updateListings({ id: listing.id, status: "live" })
      const asked = (await close()).data.account
      expect(asked.changes[0]).toMatchObject({ kind: "close", status: "pending", details: { reason: "Retiring" } })
      expect((await approval.retrieveListing(listing.id)).status).toBe("inactive")
      expect((await container.resolve(Modules.PRODUCT).retrieveProduct(shop.productIds.Mundu)).status).toBe("draft")
      const submit = await moveListingWorkflow(container).run({ input: { product_id: shop.productIds.Mundu, move: "submit", actor: "x", actor_type: "seller", seller_id: shop.sellers.kochi }, throwOnError: false })
      expect(submit.errors[0].error.message).toMatch(/asked to close/)
      expect((await api.post(`${base}/bank`, bank, owner).catch(fail)).data.message).toMatch(/Cancel that first/)

      await api.post(`/admin/v1/seller-changes/${asked.changes[0].id}/decision`, { action: "approve" }, admin)
      expect((await api.get(`${base}/account`, owner).catch(fail)).status).toBe(403)
      expect((await sellersOf().retrieveSeller(shop.sellers.kochi)).status).toBe("closed")
      const { data: orders } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id"], filters: { id: orderId } })
      expect(orders).toHaveLength(1)
      expect((await account(other)).business.display_name).toBe("blr-looms")
    })
  },
})
