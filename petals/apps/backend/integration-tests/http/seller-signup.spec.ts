import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import crypto from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"

jest.setTimeout(3 * 60 * 1000)

const fail = (error: { response: { status: number; data: { message: string } } }) => error.response
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } })

const BUSINESS = {
  business_type: "private_limited",
  legal_name: "Kochi Looms Private Limited",
  display_name: "Kochi Looms",
  gstin: "32aaacm1234f1z5",
  pan: "AAACM1234F",
  city: "Kochi",
  state: "KL",
}
const ADDRESS = {
  contact_name: "Anu Thomas",
  phone: "+91 98470 12345",
  address_1: "12 Loom Street, Mattancherry",
  city: "Kochi",
  state: "KL",
  pincode: "682002",
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    async function signUp(email: string) {
      const password = "kasavu-and-teak-2026"
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password })
      const created = await api.post(
        "/seller/v1/register",
        { name: "Anu Thomas", phone: "9847012345", display_name: "Kochi Looms" },
        bearer(reg.token)
      )
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password })
      // Confirm the email with the code we "sent" (#201).
      const spy = jest.spyOn(crypto, "randomInt").mockImplementation((() => 424242) as never)
      await api.post("/seller/v1/email/send-code", {}, bearer(login.token))
      spy.mockRestore()
      await api.post("/seller/v1/email/verify", { code: "424242" }, bearer(login.token))
      return { registerToken: reg.token as string, token: login.token as string, created: created.data }
    }

    it("rejects weak seller passwords", async () => {
      const res = await api
        .post("/auth/seller_user/emailpass/register", { email: "weak@seller.test", password: "short1" })
        .catch(fail)
      expect(res.status).toBe(400)
    })

    it("registers a draft seller with an owner user, once", async () => {
      const { created, registerToken, token } = await signUp("owner@kochilooms.test")
      expect(created.seller.status).toBe("draft")
      expect(created.seller_user).toMatchObject({ email: "owner@kochilooms.test", role: "owner" })

      const again = await api
        .post("/seller/v1/register", { name: "X", phone: "9847012345", display_name: "Y" }, bearer(registerToken))
        .catch(fail)
      expect(again.status).toBeGreaterThanOrEqual(400)

      const me = await api.get("/seller/v1/me", bearer(token))
      expect(me.data.seller.display_name).toBe("Kochi Looms")
    })

    it("saves steps 1–3, resumes, and never returns full GSTIN, PAN or account number", async () => {
      const { token, created } = await signUp("owner2@kochilooms.test")

      const start = await api.get("/seller/v1/onboarding", bearer(token))
      expect(start.data.onboarding.completed_step).toBe(0)
      expect(start.data.onboarding.steps.map((s: { key: string; available: boolean }) => [s.key, s.available])).toEqual([
        ["business", true],
        ["pickup_address", true],
        ["bank", true],
        ["documents", true],
        ["agreement", false],
      ])

      const mismatched = await api
        .post("/seller/v1/onboarding/business", { ...BUSINESS, pan: "AAACM9999F" }, bearer(token))
        .catch(fail)
      expect(mismatched.status).toBe(400)
      const wrongState = await api
        .post("/seller/v1/onboarding/business", { ...BUSINESS, state: "MH" }, bearer(token))
        .catch(fail)
      expect(wrongState.status).toBe(400)

      const business = await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(token))
      expect(business.data.onboarding.business).toMatchObject({ gstin_last4: "F1Z5", pan_last4: "234F" })
      expect(JSON.stringify(business.data)).not.toContain("AAACM1234F")

      await api.post("/seller/v1/onboarding/pickup-address", { pickup: ADDRESS }, bearer(token))
      const bank = await api.post(
        "/seller/v1/onboarding/bank",
        { account_holder: "Kochi Looms Pvt Ltd", account_number: "1234 5678 9012", confirm_account_number: "123456789012", ifsc: "sbin0001234" },
        bearer(token)
      )
      expect(bank.data.onboarding.completed_step).toBe(3)
      expect(bank.data.onboarding.bank).toEqual({ account_holder: "Kochi Looms Pvt Ltd", account_last4: "9012", ifsc: "SBIN0001234" })
      expect(JSON.stringify(bank.data)).not.toContain("123456789012")

      // Stored encrypted.
      const sellers: SellerModuleService = getContainer().resolve(SELLER_MODULE)
      const row = await sellers.retrieveSeller(created.seller.id, { relations: ["bank_accounts"] })
      expect(row.gstin_encrypted).not.toContain("32AAACM1234F1Z5")
      expect(row.bank_accounts?.[0]?.account_number_encrypted).not.toContain("123456789012")

      // Resume shows saved progress.
      const resume = await api.get("/seller/v1/onboarding", bearer(token))
      expect(resume.data.onboarding.pickup_address.pincode).toBe("682002")
      expect(resume.data.onboarding.steps.filter((s: { done: boolean }) => s.done)).toHaveLength(3)
    })

    it("refuses a GSTIN already used by another seller", async () => {
      const first = await signUp("a@first.test")
      await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(first.token))
      const second = await signUp("b@second.test")
      const res = await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(second.token)).catch(fail)
      expect(res.status).toBeGreaterThanOrEqual(400)
      expect(res.data.message).toContain("contact seller support")
    })

    it("enforces one seller per GSTIN in the database, not only in code", async () => {
      const sellers: SellerModuleService = getContainer().resolve(SELLER_MODULE)
      const [a, b] = await sellers.createSellers([
        { handle: "race-a", display_name: "A" },
        { handle: "race-b", display_name: "B" },
      ])
      await sellers.updateSellers({ id: a.id, gstin_hash: "same-hash" })
      await expect(sellers.updateSellers({ id: b.id, gstin_hash: "same-hash" })).rejects.toThrow()
    })

    it("locks the details once under review, and keeps catalogue routes closed until approved", async () => {
      const { token, created } = await signUp("owner3@kochilooms.test")
      expect((await api.get("/seller/v1/products", bearer(token)).catch(fail)).status).toBe(403)

      const sellers: SellerModuleService = getContainer().resolve(SELLER_MODULE)
      await sellers.updateSellers({ id: created.seller.id, status: "in_review" })
      const res = await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(token)).catch(fail)
      expect(res.status).toBe(400)
      expect(res.data.message).toContain("under review")
    })

    it("denies every /seller/v1 route without a seller login (deny by default)", async () => {
      const spec = JSON.parse(readFileSync(join(__dirname, "../../../../../docs/api/openapi.json"), "utf8"))
      const paths = Object.entries(spec.paths as Record<string, Record<string, unknown>>).filter(([p]) =>
        p.startsWith("/seller/v1/")
      )
      expect(paths.length).toBeGreaterThan(5)
      for (const [path, ops] of paths) {
        const url = path.replace(/\{[^}]+\}/g, "prod_TEST")
        for (const method of Object.keys(ops)) {
          const res =
            method === "get"
              ? await api.get(url).catch(fail)
              : await api.post(url, {}).catch(fail)
          expect([path, method, res.status]).toEqual([path, method, 401])
        }
      }
    })

    it("needs a registered seller login for onboarding", async () => {
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", {
        email: "half@seller.test",
        password: "kasavu-and-teak-2026",
      })
      expect((await api.get("/seller/v1/onboarding", bearer(reg.token)).catch(fail)).status).toBe(401)
      expect((await api.get("/seller/v1/onboarding").catch(fail)).status).toBe(401)
    })
  },
})
