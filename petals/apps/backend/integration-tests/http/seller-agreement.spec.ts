import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { POLICY_MODULE } from "../../src/modules/policy"
import type PolicyModuleService from "../../src/modules/policy/service"
import policySellerAgreementV1 from "../../src/migration-scripts/policy-seller-agreement-v1"
import policySellerAgreementV12 from "../../src/migration-scripts/policy-seller-agreement-v1-2"
import policySellerAgreementV11 from "../../src/migration-scripts/policy-seller-agreement-v1-1"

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
    const sellers = () => getContainer().resolve<SellerModuleService>(SELLER_MODULE)

    beforeEach(async () => {
      await policySellerAgreementV1({ container: getContainer() } as never)
    })

    /** A seller with a confirmed email; `complete` fills steps 1–4. */
    async function seller(complete: boolean) {
      n += 1
      const email = `owner${n}@agree.test`
      const password = "kasavu-and-teak-2026"
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password })
      const { data } = await api.post("/seller/v1/register", { name: "Anu", phone: "9847012345", display_name: "Kochi Looms" }, bearer(reg.token))
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password })
      const token = login.token as string
      const [me] = await sellers().listSellerUsers({ email })
      await sellers().updateSellerUsers({ id: me.id, email_verified_at: new Date() })
      if (complete) {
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
      }
      return { token, sellerId: data.seller.id as string, userId: me.id as string }
    }

    it("signs the agreement as step 5 and sends the application for review", async () => {
      const { token, sellerId } = await seller(true)
      const view = await api.get("/seller/v1/agreement", bearer(token))
      expect(view.data.agreement.version).toBe("1.0")
      expect(view.data.agreement.content).toContain("12%")
      expect(view.data.needs_acceptance).toBe(true)

      const progress = await api.get("/seller/v1/onboarding", bearer(token))
      expect(progress.data.onboarding.steps.find((s: { key: string }) => s.key === "agreement")).toMatchObject({ available: true, done: false })

      const unticked = await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Anu Thomas", agree: false }, bearer(token)).catch(fail)
      expect(unticked.status).toBe(400)
      const stale = await api.post("/seller/v1/agreement/accept", { version: "0.9", signed_name: "Anu Thomas", agree: true }, bearer(token)).catch(fail)
      expect(stale.status).toBe(400)
      expect(stale.data.message).toContain("changed since you opened it")

      const ok = await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Anu Thomas", agree: true }, bearer(token))
      expect(ok.data).toMatchObject({ accepted: "1.0", submitted: true })
      expect(ok.data.onboarding.status).toBe("submitted")

      const [signed] = await sellers().listSellerAgreements({ seller_id: sellerId })
      expect(signed).toMatchObject({ version: "1.0", signed_name: "Anu Thomas" })
      expect(signed.content_hash).toMatch(/^[a-f0-9]{64}$/)
      const s = await sellers().retrieveSeller(sellerId)
      expect(s.status).toBe("submitted")
      expect(s.submitted_at).toBeTruthy()
    })

    it("keeps one signature per version when accept is sent twice at once", async () => {
      const { token, sellerId } = await seller(true)
      const body = { version: "1.0", signed_name: "Anu Thomas", agree: true }
      await Promise.all([1, 2, 3].map(() => api.post("/seller/v1/agreement/accept", body, bearer(token)).catch(fail)))
      expect(await sellers().listSellerAgreements({ seller_id: sellerId })).toHaveLength(1)
      expect((await sellers().retrieveSeller(sellerId)).status).toBe("submitted")
    })

    it("refuses to submit with steps missing, and refuses staff", async () => {
      const { token, sellerId } = await seller(false)
      const early = await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Anu Thomas", agree: true }, bearer(token)).catch(fail)
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("Finish these steps first")

      const staffUser = await sellers().createSellerUsers({ email: `staff${n}@agree.test`, seller_id: sellerId, status: "active", role: "staff", email_verified_at: new Date() })
      const identity = await getContainer().resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: staffUser.email }] })
      const { projectConfig } = getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const staffToken = generateJwtToken({ actor_id: staffUser.id, actor_type: "seller_user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })
      const staff = await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Staff", agree: true }, bearer(staffToken)).catch(fail)
      expect(staff.status).toBe(403)
    })

    it("asks for acceptance again when a new version is published", async () => {
      const { token, sellerId } = await seller(true)
      await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Anu Thomas", agree: true }, bearer(token))
      await sellers().updateSellers({ id: sellerId, status: "approved" })

      const adminUser = await getContainer().resolve(Modules.USER).createUsers({ email: "legal@test.local" })
      const identity = await getContainer().resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "legal@test.local" }] })
      const { projectConfig } = getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const admin = bearer(generateJwtToken({ actor_id: adminUser.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }))

      const text = "# Seller agreement\n\nVersion 1.1. The commission is 12% plus ₹20 per package. More terms follow here."
      const published = await api.post("/admin/v1/policies", { type: "seller_agreement", version: "1.1", effective_from: new Date().toISOString(), content: text }, admin)
      expect(published.status).toBe(201)
      const dup = await api.post("/admin/v1/policies", { type: "seller_agreement", version: "1.1", effective_from: new Date().toISOString(), content: text }, admin).catch(fail)
      expect(dup.status).toBeGreaterThanOrEqual(400)

      const view = await api.get("/seller/v1/agreement", bearer(token))
      expect(view.data).toMatchObject({ needs_acceptance: true, signed: { version: "1.0" }, agreement: { version: "1.1" } })
      const again = await api.post("/seller/v1/agreement/accept", { version: "1.1", signed_name: "Anu Thomas", agree: true }, bearer(token))
      expect(again.data).toMatchObject({ accepted: "1.1", submitted: false })
      expect((await sellers().retrieveSeller(sellerId)).status).toBe("approved")
      expect(await getContainer().resolve<PolicyModuleService>(POLICY_MODULE).listPolicyVersions({ type: "seller_agreement" })).toHaveLength(2)
    })

    it("asks sellers who accepted 1.0 to accept 1.1, which has the 15% commission", async () => {
      const { token } = await seller(true)
      await api.post("/seller/v1/agreement/accept", { version: "1.0", signed_name: "Anu Thomas", agree: true }, bearer(token))
      await policySellerAgreementV11({ container: getContainer() } as never)
      await policySellerAgreementV11({ container: getContainer() } as never) // runs twice without duplicates

      const { data } = await api.get("/seller/v1/agreement", bearer(token))
      expect(data).toMatchObject({ needs_acceptance: true, signed: { version: "1.0" }, agreement: { version: "1.1" } })
      expect(data.agreement.content).toContain("commission of 15%")
      expect(await getContainer().resolve<PolicyModuleService>(POLICY_MODULE).listPolicyVersions({ type: "seller_agreement" })).toHaveLength(2)
    })

    it("replaces 1.1 with 1.2 on its start date, with the new coupon and courier cost terms", async () => {
      await policySellerAgreementV11({ container: getContainer() } as never)
      await policySellerAgreementV12({ container: getContainer() } as never)
      await policySellerAgreementV12({ container: getContainer() } as never)
      const policies = getContainer().resolve<PolicyModuleService>(POLICY_MODULE)
      expect((await policies.currentVersion("seller_agreement", new Date("2026-12-27T12:00:00Z")))?.version).toBe("1.1")
      const next = await policies.currentVersion("seller_agreement", new Date("2026-12-28T12:00:00Z"))
      expect(next).toMatchObject({ version: "1.2", content: expect.stringMatching(/Version 1\.2 · effective 28 December 2026[\s\S]*commission of 15%[\s\S]*6\.5 When we pay for a shopper's coupon[\s\S]*share equally the courier cost/) })
      expect(next!.content).not.toContain("for shopper refusals of cash on delivery")
    })
  },
})
