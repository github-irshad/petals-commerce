import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } })

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n")
const BUSINESS = {
  business_type: "private_limited",
  legal_name: "Kochi Looms Private Limited",
  display_name: "Kochi Looms",
  gstin: "32AAACM1234F1Z5",
  pan: "AAACM1234F",
  city: "Kochi",
  state: "KL",
}
const ADDRESS = { contact_name: "Anu Thomas", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" }
const BANK = { account_holder: "Kochi Looms Pvt Ltd", account_number: "123456789012", confirm_account_number: "123456789012", ifsc: "SBIN0001234" }

function form(type: string, file: Buffer) {
  const fd = new FormData()
  fd.append("type", type)
  fd.append("file", new Blob([new Uint8Array(file)]), "doc.pdf")
  return fd
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let n = 0
    async function adminToken(email: string) {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: email }],
      })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return {
        id: user.id,
        headers: bearer(
          generateJwtToken(
            { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
            { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
          )
        ),
      }
    }

    /** A seller who finished steps 1–4. Submitting is part of #103, so the test sets the status. */
    async function submittedSeller() {
      n += 1
      const email = `owner${n}@verify.test`
      const password = "kasavu-and-teak-2026"
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password })
      const { data } = await api.post("/seller/v1/register", { name: "Anu", phone: "9847012345", display_name: "Kochi Looms" }, bearer(reg.token))
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password })
      // Email confirmed (the code flow itself is tested in seller-signup and seller-email-code).
      const sellerService = getContainer().resolve("seller") as { listSellerUsers: Function; updateSellerUsers: Function }
      const [me] = await sellerService.listSellerUsers({ email })
      await sellerService.updateSellerUsers({ id: me.id, email_verified_at: new Date() })
      const token = login.token as string
      // Each seller needs its own GSTIN and PAN.
      const pan = `AAAC${"KLMNPQRSTU"[n % 10]}1234F`
      await api.post("/seller/v1/onboarding/business", { ...BUSINESS, pan, gstin: `32${pan}1Z5` }, bearer(token))
      await api.post("/seller/v1/onboarding/pickup-address", { pickup: ADDRESS }, bearer(token))
      await api.post("/seller/v1/onboarding/bank", BANK, bearer(token))
      await api.post(
        "/seller/v1/onboarding/documents/profile",
        { selling_categories: ["womens-wear"], sells_other_brands: false, grievance_contact: { name: "Anu", phone: "9847012345", email } },
        bearer(token)
      )
      for (const t of ["gst_certificate", "pan_card", "cancelled_cheque"]) {
        await api.post("/seller/v1/onboarding/documents", form(t, PDF), bearer(token))
      }
      const sellers: SellerModuleService = getContainer().resolve(SELLER_MODULE)
      await sellers.updateSellers({ id: data.seller.id, status: "submitted", submitted_at: new Date() })
      return { token, sellerId: data.seller.id as string }
    }

    it("verifies every check, keeps an audit trail, then approves", async () => {
      const admin = await adminToken("ops@verify.test")
      const { sellerId } = await submittedSeller()

      const queue = await api.get("/admin/v1/seller-verification", admin.headers)
      expect(queue.data.sellers.map((s: { id: string }) => s.id)).toContain(sellerId)

      const view = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      expect(view.headers["cache-control"]).toBe("no-store")
      expect(view.data.seller.gstin).toMatch(/^32AAAC[A-Z]1234F1Z5$/)
      expect(view.data.seller.pan).toBe(view.data.seller.gstin.slice(2, 12))
      expect(view.data.bank_account.account_number).toBe("123456789012")
      expect(view.data.requirements.map((r: { type: string }) => r.type)).toEqual([
        "identity_call", "email", "gstin", "pan", "bank_account", "document", "document", "document",
      ])
      expect(view.data.can_approve).toBe(false)

      // Approving early is refused and names what's open.
      const early = await api.post(`/admin/v1/sellers/${sellerId}/verification/decision`, { action: "approve" }, admin.headers).catch(fail)
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("GSTIN")

      for (const type of ["identity_call", "email", "gstin", "pan", "bank_account"]) {
        const r = await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type, status: "verified", notes: "Checked on call" }, admin.headers)
        expect(r.status).toBe(201)
      }
      for (const doc of view.data.documents) {
        await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type: "document", subject_id: doc.id, status: "verified" }, admin.headers)
      }

      const ready = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      expect(ready.data.seller.status).toBe("in_review")
      expect(ready.data.owner.email_verified_at).toBeTruthy()
      expect(ready.data.documents.every((d: { status: string }) => d.status === "accepted")).toBe(true)
      expect(ready.data.can_approve).toBe(true)

      const approved = await api.post(`/admin/v1/sellers/${sellerId}/verification/decision`, { action: "approve" }, admin.headers)
      expect(approved.data.status).toBe("approved")

      const after = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      expect(after.data.seller.approved_at).toBeTruthy()
      expect(after.data.history).toHaveLength(9) // 8 checks + the decision
      expect(after.data.history.every((h: { checked_by: string }) => h.checked_by === admin.id)).toBe(true)
      // Newest first. The decision can share a millisecond with the last check, so look it up rather than assume index 0.
      const times = after.data.history.map((h: { checked_at: string }) => new Date(h.checked_at).getTime())
      expect(times).toEqual([...times].sort((x: number, y: number) => y - x))
      expect(after.data.history.slice(0, 2)).toEqual(expect.arrayContaining([expect.objectContaining({ type: "decision", status: "approved" })]))

      // Decided applications take no more checks.
      const late = await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type: "gstin", status: "rejected", notes: "x" }, admin.headers).catch(fail)
      expect(late.status).toBe(400)
    })

    it("sends the application back with what to fix, and the seller sees it", async () => {
      const admin = await adminToken("ops2@verify.test")
      const { token, sellerId } = await submittedSeller()
      const view = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      const cheque = view.data.documents.find((d: { type: string }) => d.type === "cancelled_cheque")

      const noNote = await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type: "pan", status: "rejected" }, admin.headers).catch(fail)
      expect(noNote.status).toBe(400)

      await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type: "document", subject_id: cheque.id, status: "rejected", notes: "Name on the cheque is cut off." }, admin.headers)
      await api.post(`/admin/v1/sellers/${sellerId}/verification/checks`, { type: "bank_account", status: "rejected", notes: "IFSC doesn't match the cheque." }, admin.headers)
      const back = await api.post(`/admin/v1/sellers/${sellerId}/verification/decision`, { action: "request_changes", note: "Please fix your bank details." }, admin.headers)
      expect(back.data.status).toBe("needs_changes")

      const mine = await api.get("/seller/v1/onboarding", bearer(token))
      expect(mine.data.onboarding).toMatchObject({ status: "needs_changes", editable: true, review_note: "Please fix your bank details." })
      expect(mine.data.onboarding.changes_requested).toEqual([
        { type: "bank_account", document_type: null, label: "Bank account", note: "IFSC doesn't match the cheque." },
        { type: "document", document_type: "cancelled_cheque", label: "Cancelled cheque or bank statement", note: "Name on the cheque is cut off." },
      ])
      // The rejected document has to be uploaded again.
      expect(mine.data.onboarding.steps.find((s: { key: string }) => s.key === "documents").done).toBe(false)

      // A new bank account is a new subject: pending again, not rejected.
      await api.post("/seller/v1/onboarding/bank", { ...BANK, account_number: "999988887777", confirm_account_number: "999988887777" }, bearer(token))
      const fresh = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      expect(fresh.data.requirements.find((r: { type: string }) => r.type === "bank_account").status).toBe("pending")
    })

    it("rejects an application with a reason: the account closes and the decision is kept", async () => {
      const admin = await adminToken("ops5@verify.test")
      const { token, sellerId } = await submittedSeller()
      const decide = (body: Record<string, unknown>) => api.post(`/admin/v1/sellers/${sellerId}/verification/decision`, body, admin.headers).catch(fail)

      expect((await decide({ action: "reject" })).status).toBe(400)
      expect((await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)).data.seller.status).toBe("submitted")

      const res = await decide({ action: "reject", note: "We don't sell this kind of product." })
      expect(res.data.status).toBe("closed")

      const after = await api.get(`/admin/v1/sellers/${sellerId}/verification`, admin.headers)
      expect(after.data.can_approve).toBe(false)
      expect(after.data.history[0]).toMatchObject({ type: "decision", status: "rejected", notes: "We don't sell this kind of product.", checked_by: admin.id, checked_by_name: "ops5@verify.test" })
      const queue = await api.get("/admin/v1/seller-verification", admin.headers)
      expect(queue.data.sellers.map((s: { id: string }) => s.id)).not.toContain(sellerId)

      // Seller Centre is closed to them, and a rejected application can't be approved.
      expect((await api.get("/seller/v1/onboarding", bearer(token)).catch(fail)).status).toBe(403)
      expect((await decide({ action: "approve" })).status).toBe(400)
      expect((await decide({ action: "reject", note: "Again" })).status).toBe(400)
    })

    it("takes only one of two decisions made at the same moment", async () => {
      const [one, two] = [await adminToken("ops6@verify.test"), await adminToken("ops7@verify.test")]
      const { sellerId } = await submittedSeller()
      const decide = (action: string, headers: object) => api.post(`/admin/v1/sellers/${sellerId}/verification/decision`, { action, note: "Decided." }, headers).catch(fail)
      const results = await Promise.all([decide("reject", one.headers), decide("request_changes", two.headers), decide("reject", two.headers)])
      expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400])
      const view = await api.get(`/admin/v1/sellers/${sellerId}/verification`, one.headers)
      expect(view.data.history.filter((h: { type: string }) => h.type === "decision")).toHaveLength(1)
      expect(view.data.seller.status).toBe(results.find((r) => r.status === 200)!.data.status)
    })

    it("refuses documents of another seller, and non-admins", async () => {
      const admin = await adminToken("ops3@verify.test")
      const a = await submittedSeller()
      const b = await submittedSeller()
      const bView = await api.get(`/admin/v1/sellers/${b.sellerId}/verification`, admin.headers)
      const res = await api
        .post(`/admin/v1/sellers/${a.sellerId}/verification/checks`, { type: "document", subject_id: bView.data.documents[0].id, status: "verified" }, admin.headers)
        .catch(fail)
      expect(res.status).toBe(400)

      for (const [method, path] of [
        ["get", "/admin/v1/seller-verification"],
        ["get", `/admin/v1/sellers/${a.sellerId}/verification`],
        ["post", `/admin/v1/sellers/${a.sellerId}/verification/checks`],
        ["post", `/admin/v1/sellers/${a.sellerId}/verification/decision`],
      ] as const) {
        const r = await (method === "get" ? api.get(path, bearer(a.token)) : api.post(path, {}, bearer(a.token))).catch(fail)
        expect(r.status).toBe(401)
      }
    })

    it("flags an application that shares details with a suspended seller, and never tells the applicant", async () => {
      const admin = await adminToken("ops4@verify.test")
      const sellers = getContainer().resolve(SELLER_MODULE) as any
      const old = await submittedSeller()
      const flags = async (id: string) => (await api.get("/admin/v1/seller-verification", admin.headers)).data.sellers.find((s: { id: string }) => s.id === id).repeat_account
      const DEVICE = "3f2b8c1e-7a4d-4e5f-9a6b-0c1d2e3f4a5b"

      const email = "someone.new@gmail.com"
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password: "kasavu-and-teak-2026" })
      const { data: made } = await api.post("/seller/v1/register", { name: "Biju", phone: "9000000001", display_name: "New Looms" }, { headers: { ...bearer(reg.token).headers, "x-sbm-device": DEVICE } })
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password: "kasavu-and-teak-2026" })
      const me = bearer(login.token)
      await sellers.updateSellerUsers({ id: made.seller_user.id, email_verified_at: new Date() })
      const id = made.seller.id as string
      const oldPan = (await api.get(`/admin/v1/sellers/${old.sellerId}/verification`, admin.headers)).data.seller.pan as string

      // The old seller's own PAN is refused as before; the try is remembered.
      expect((await api.post("/seller/v1/onboarding/business", { ...BUSINESS, pan: oldPan, gstin: `29${oldPan}1Z5`, state: "KA", city: "Bengaluru" }, me).catch(fail)).data.message).toMatch(/contact seller support/)
      await api.post("/seller/v1/onboarding/business", { ...BUSINESS, pan: "ZZZCK9999Z", gstin: "32ZZZCK9999Z1Z5" }, me)
      // Same account number at another bank is another account.
      await api.post("/seller/v1/onboarding/bank", { ...BANK, ifsc: "HDFC0001234" }, me)
      await sellers.updateSellers({ id, status: "submitted", submitted_at: new Date() })
      expect(await flags(id)).toEqual([])

      // Suspended later: only now does the shared PAN count.
      await sellers.updateSellers({ id: old.sellerId, status: "suspended" })
      expect(await flags(id)).toEqual([{ seller_id: old.sellerId, display_name: "Kochi Looms", legal_name: BUSINESS.legal_name, status: "suspended", on: ["pan"] }])

      // A seller who closed their own account isn't flagged; a rejected applicant is.
      await sellers.updateSellers({ id: old.sellerId, status: "closed" })
      expect(await flags(id)).toEqual([])
      await sellers.updateSellers({ id: old.sellerId, status: "in_review" })
      await api.post(`/admin/v1/sellers/${old.sellerId}/verification/decision`, { action: "reject", note: "Not a fit." }, admin.headers)
      expect(await flags(id)).toMatchObject([{ seller_id: old.sellerId, status: "rejected", on: ["pan"] }])
      await sellers.updateSellers({ id: old.sellerId, status: "suspended" })

      // The same bank account, phone (written differently), inbox and browser.
      await sellers.updateSellers({ id, status: "draft" })
      await api.post("/seller/v1/onboarding/bank", BANK, me)
      const [oldUser] = await sellers.listSellerUsers({ seller_id: old.sellerId })
      await sellers.updateSellerUsers({ id: oldUser.id, email: "Some.One.New+shop@googlemail.com" })
      await sellers.updateSellerUsers({ id: made.seller_user.id, phone: "+91 98470 12345" })
      const [device] = await sellers.listSellerDevices({ seller_id: id })
      expect(device.device_hash).not.toContain(DEVICE)
      await sellers.createSellerDevices({ seller_id: old.sellerId, device_hash: device.device_hash })
      await sellers.updateSellers({ id, status: "submitted" })
      expect((await flags(id))[0].on).toEqual(["pan", "bank_account", "phone", "email", "device"])
      expect((await api.get(`/admin/v1/sellers/${id}/verification`, admin.headers)).data.repeat_account[0].seller_id).toBe(old.sellerId)

      // Coming back on the same browser adds nothing, a made-up id is ignored, and the applicant sees no flag.
      const mine = await api.get("/seller/v1/onboarding", { headers: { ...me.headers, "x-sbm-device": DEVICE } })
      await api.get("/seller/v1/onboarding", { headers: { ...me.headers, "x-sbm-device": "not-an-id" } })
      expect(await sellers.listSellerDevices({ seller_id: id })).toHaveLength(1)
      expect(JSON.stringify(mine.data)).not.toMatch(/repeat|clash|suspended/i)
    })
  },
})
