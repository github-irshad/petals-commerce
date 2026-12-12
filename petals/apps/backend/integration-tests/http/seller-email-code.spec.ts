import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import crypto from "node:crypto"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: { message: string } & Record<string, any> }
const fail = (error: { response: Res }) => error.response
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } })
const PASSWORD = "kasavu-and-teak-2026"
const BUSINESS = { business_type: "private_limited", legal_name: "Kochi Looms Pvt Ltd", display_name: "Kochi Looms", gstin: "32AAACK1234F1Z5", pan: "AAACK1234F", city: "Kochi", state: "KL" }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const sellers = () => getContainer().resolve<SellerModuleService>(SELLER_MODULE)

    async function signUp(email: string) {
      const { data: reg } = await api.post("/auth/seller_user/emailpass/register", { email, password: PASSWORD })
      await api.post("/seller/v1/register", { name: "Anu", phone: "9847012345", display_name: "Kochi Looms" }, bearer(reg.token))
      const { data: login } = await api.post("/auth/seller_user/emailpass", { email, password: PASSWORD })
      return login.token as string
    }
    const sendCode = async (token: string, code = 135790) => {
      const spy = jest.spyOn(crypto, "randomInt").mockImplementation((() => code) as never)
      try {
        return await api.post("/seller/v1/email/send-code", {}, bearer(token)).catch(fail)
      } finally {
        spy.mockRestore()
      }
    }

    it("blocks an unconfirmed account until the right code, and doesn't keep the code", async () => {
      const token = await signUp("anu@kochi.test")
      const progress = await api.get("/seller/v1/onboarding", bearer(token))
      expect(progress.data.onboarding).toMatchObject({ email_verified: false, email: "anu@kochi.test" })
      const blocked = await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(token)).catch(fail)
      expect(blocked.status).toBe(403)

      const sent = await sendCode(token)
      expect(sent.status).toBe(200)
      expect(sent.data.sent_to).toBe("anu@kochi.test")
      const again = await sendCode(token)
      expect(again.status).toBe(400)
      expect(again.data.message).toContain("in a minute")

      const [note] = await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ template: "seller-email-code" })
      expect(note).toMatchObject({ to: "anu@kochi.test", channel: "email", status: "success" })
      expect(JSON.stringify(note.data)).not.toContain("135790")

      const bad = await api.post("/seller/v1/email/verify", { code: "000000" }, bearer(token)).catch(fail)
      expect(bad.status).toBe(400)
      const malformed = await api.post("/seller/v1/email/verify", { code: "12ab" }, bearer(token)).catch(fail)
      expect(malformed.status).toBe(400)

      const ok = await api.post("/seller/v1/email/verify", { code: "135790" }, bearer(token))
      expect(ok.data.email_verified).toBe(true)
      expect((await api.get("/seller/v1/onboarding", bearer(token))).data.onboarding.email_verified).toBe(true)
      expect((await api.post("/seller/v1/onboarding/business", BUSINESS, bearer(token))).status).toBe(200)
      const after = await sendCode(token)
      expect(after.data.message).toContain("already confirmed")
    })

    it("stops after 5 wrong tries and refuses expired codes", async () => {
      const token = await signUp("ravi@kochi.test")
      await sendCode(token, 246802)
      const [code] = await sellers().listSellerEmailCodes({})
      await sellers().updateSellerEmailCodes({ id: code.id, attempts: 5 })
      const locked = await api.post("/seller/v1/email/verify", { code: "246802" }, bearer(token)).catch(fail)
      expect(locked.data.message).toContain("Too many wrong tries")

      await sellers().updateSellerEmailCodes({ id: code.id, attempts: 0, expires_at: new Date(Date.now() - 1000) })
      const expired = await api.post("/seller/v1/email/verify", { code: "246802" }, bearer(token)).catch(fail)
      expect(expired.data.message).toContain("expired")
    })

    it("counts parallel guesses, and caps wrong tries across codes per day", async () => {
      const token = await signUp("par@kochi.test")
      await sendCode(token, 777777)
      const guesses = await Promise.all(
        Array.from({ length: 12 }, (_, i) => api.post("/seller/v1/email/verify", { code: String(100000 + i) }, bearer(token)).catch(fail))
      )
      expect(guesses.every((g) => g.status === 400)).toBe(true)
      const [code] = await sellers().listSellerEmailCodes({ seller_user_id: (await sellers().listSellerUsers({ email: "par@kochi.test" }))[0].id })
      expect(code.attempts).toBe(5)
      // Even the right code is refused once the 5 tries are used.
      const right = await api.post("/seller/v1/email/verify", { code: "777777" }, bearer(token)).catch(fail)
      expect(right.status).toBe(400)

      // 10 wrong tries in a day (across codes) block new codes too.
      await sellers().createSellerEmailCodes({ seller_user_id: code.seller_user_id, code_hash: "x", expires_at: new Date(Date.now() - 1000), attempts: 5 })
      const pg = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.raw(`update seller_email_code set created_at = now() - interval '2 minutes'`)
      const blocked = await sendCode(token)
      expect(blocked.data.message).toContain("Too many wrong codes today")
    })

    it("frees an email held by an old unconfirmed sign-up, but not a recent or confirmed one", async () => {
      await signUp("taken@kochi.test")
      const retry = await api.post("/auth/seller_user/emailpass/register", { email: "taken@kochi.test", password: PASSWORD }).catch(fail)
      expect(retry.status).toBeGreaterThanOrEqual(400) // too recent

      // Make the first sign-up 4 days old.
      const pg = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await pg.raw(`update seller_user set created_at = now() - interval '4 days' where email = 'taken@kochi.test'`)
      const fresh = await api.post("/auth/seller_user/emailpass/register", { email: "taken@kochi.test", password: "another-pass-2026" })
      expect(fresh.data.token).toBeTruthy()
      expect(await sellers().listSellerUsers({ email: "taken@kochi.test" })).toHaveLength(0)

      // An unconfirmed sign-up that saved details is never released.
      await signUp("saved@kochi.test")
      const [savedUser] = await sellers().listSellerUsers({ email: "saved@kochi.test" }, { relations: ["seller"] })
      await sellers().updateSellers({ id: savedUser.seller!.id, onboarding_step: 1, gstin_hash: "h-saved" })
      await pg.raw(`update seller_user set created_at = now() - interval '30 days' where email = 'saved@kochi.test'`)
      const keep = await api.post("/auth/seller_user/emailpass/register", { email: "saved@kochi.test", password: "another-pass-2026" }).catch(fail)
      expect(keep.status).toBeGreaterThanOrEqual(400)
      expect(await sellers().listSellerUsers({ email: "saved@kochi.test" })).toHaveLength(1)

      // A confirmed account is never released, however old.
      const token = await signUp("kept@kochi.test")
      await sendCode(token, 112233)
      await api.post("/seller/v1/email/verify", { code: "112233" }, bearer(token))
      await pg.raw(`update seller_user set created_at = now() - interval '30 days' where email = 'kept@kochi.test'`)
      const steal = await api.post("/auth/seller_user/emailpass/register", { email: "kept@kochi.test", password: "another-pass-2026" }).catch(fail)
      expect(steal.status).toBeGreaterThanOrEqual(400)
      expect(await sellers().listSellerUsers({ email: "kept@kochi.test" })).toHaveLength(1)
    })
  },
})
