import crypto from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const settle = (p: Promise<Res>) => p.catch((error: { response: Res }) => error.response)

// RFC 6238 code from a base32 secret, as an authenticator app makes it.
function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const ch of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0")
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const h = crypto.createHmac("sha1", key).update(counter).digest()
  const o = h[h.length - 1] & 0xf
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

// Admin two-step sign-in is required (board #37). Off by default in tests;
// this file turns it on.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    beforeAll(() => {
      process.env.ADMIN_MFA_REQUIRED = "true"
    })
    afterAll(() => {
      delete process.env.ADMIN_MFA_REQUIRED
    })

    const EMAIL = "team@test.local"
    const PASSWORD = "Long-enough-pass-1"
    const as = (token: string) => ({ headers: { authorization: `Bearer ${token}` } })

    // A team member with a password, signed in without two-step yet.
    async function teamMember() {
      const container = getContainer()
      const auth = container.resolve(Modules.AUTH)
      const user = await container.resolve(Modules.USER).createUsers({ email: EMAIL })
      const { authIdentity } = await auth.register("emailpass", { body: { email: EMAIL, password: PASSWORD } } as never)
      await auth.updateAuthIdentities({ id: authIdentity!.id, app_metadata: { user_id: user.id } })
      const login = await api.post("/auth/user/emailpass", { email: EMAIL, password: PASSWORD })
      return { user, identityId: authIdentity!.id, token: login.data.token as string }
    }

    async function turnOnTwoStep(token: string) {
      const start = await api.post("/auth/mfa/factors", { provider: "totp" }, as(token))
      const verify = await api.post(`/auth/mfa/factors/${start.data.mfa_factor.id}/verify`, { code: totp(start.data.secret) }, as(token))
      expect(verify.status).toBe(200)
      return start.data as { secret: string; otpauth_url: string }
    }

    it("blocks admin for a team member without two-step, except what Profile needs to set it up", async () => {
      const { token } = await teamMember()
      const blocked = await settle(api.get("/admin/products", as(token)))
      expect(blocked.status).toBe(403)
      expect(blocked.data.message).toContain("Turn on two-step sign-in")
      expect((await settle(api.post("/admin/products", { title: "x" }, as(token)))).status).toBe(403)
      // Setup reads stay open.
      expect((await api.get("/admin/users/me", as(token))).status).toBe(200)
      expect((await api.get("/admin/stores", as(token))).status).toBe(200)
      // A setup read path with a write method is not open.
      expect((await settle(api.post("/admin/users/me", {}, as(token)))).status).not.toBe(200)
    })

    it("after setup, the old sign-in must sign in again; a new sign-in needs the code and then works", async () => {
      const { token } = await teamMember()
      const setup = await turnOnTwoStep(token)
      // The authenticator app shows our name, not Medusa's.
      expect(decodeURIComponent(setup.otpauth_url)).toContain("issuer=Selected by Mike")

      const stale = await settle(api.get("/admin/products", as(token)))
      expect(stale.status).toBe(401)
      expect(stale.data.message).toContain("sign in again")

      // Password alone: a challenge, and its token can't use admin.
      const login = await api.post("/auth/user/emailpass", { email: EMAIL, password: PASSWORD })
      expect(login.data.mfa_challenge?.id).toBeTruthy()
      expect((await settle(api.get("/admin/products", as(login.data.token)))).status).toBe(401)

      // A wrong code is refused; the right one gives a working token.
      const wrong = await settle(api.post(`/auth/mfa/challenges/${login.data.mfa_challenge.id}/verify`, { method: "totp", code: "000000" }, as(login.data.token)))
      expect(wrong.status).toBeGreaterThanOrEqual(400)
      const done = await api.post(`/auth/mfa/challenges/${login.data.mfa_challenge.id}/verify`, { method: "totp", code: totp(setup.secret) }, as(login.data.token))
      expect((await api.get("/admin/products", as(done.data.token))).status).toBe(200)
    })

    it("leaves invite acceptance (no user yet) and other actors alone", async () => {
      const container = getContainer()
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "invitee@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const pending = generateJwtToken({ actor_id: "", actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })
      // Reaches Medusa's own invite check (a bad invite token), not our 403.
      const accept = await settle(api.post("/admin/invites/accept?token=bad", { first_name: "A", last_name: "B" }, as(pending)))
      expect(accept.status).not.toBe(403)
      expect(accept.data.message ?? "").not.toContain("two-step")
    })
  },
})
