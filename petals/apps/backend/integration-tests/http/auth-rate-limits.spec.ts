import { createApiKeysWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any>; headers: Record<string, string> }
const settle = (p: Promise<Res>) => p.catch((error: { response: Res }) => error.response)

// Rate limits on auth routes (board #36). Limits are off in other test files
// (they share one IP); this file turns them on to check each route is covered.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    beforeAll(() => {
      process.env.RATE_LIMIT_IN_TESTS = "1"
    })
    afterAll(() => {
      delete process.env.RATE_LIMIT_IN_TESTS
    })

    const post = (path: string, body: object = {}) => settle(api.post(path, body))

    it("limits admin login tries per visitor and email", async () => {
      const statuses: number[] = []
      for (let i = 0; i < 11; i++) {
        statuses.push((await post("/auth/user/emailpass", { email: "Admin@Example.com", password: `wrong-${i}` })).status)
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true)
      const last = await post("/auth/user/emailpass", { email: "admin@example.com", password: "wrong" })
      expect(last.status).toBe(429)
      expect(Number(last.headers["retry-after"])).toBeGreaterThan(0)
      expect(last.data.message).toMatch(/Too many attempts/)
    })

    it("limits reset-password emails per account and per visitor", async () => {
      for (let i = 0; i < 3; i++) {
        expect((await post("/auth/seller_user/emailpass/reset-password", { identifier: "seller@example.com" })).status).toBe(201)
      }
      expect((await post("/auth/seller_user/emailpass/reset-password", { identifier: "SELLER@example.com" })).status).toBe(429)
      // An admin login with the same email is counted on its own.
      expect((await post("/auth/user/emailpass/reset-password", { identifier: "seller@example.com" })).status).toBe(201)
      // Per visitor: 5 an hour across addresses (the refused one above counted).
      expect((await post("/auth/user/emailpass/reset-password", { identifier: "other@example.com" })).status).toBe(429)
    })

    // Two-step routes need a signed-in login first (Medusa checks it before our
    // limits); their per-login key is unit tested. Confirm is open, so check it here.
    it("limits verification code tries", async () => {
      for (let i = 0; i < 10; i++) expect((await post("/auth/verification/confirm", { code: "000000" })).status).not.toBe(429)
      expect((await post("/auth/verification/confirm", { code: "000000" })).status).toBe(429)
    })

    // Many shoppers can share one address, so 60 an hour. Refused bodies count too, and send nothing.
    it.each(["send", "signup"])("lets one address ask 60 times an hour for sign-in %s", async (step) => {
      const { result } = await createApiKeysWorkflow(getContainer()).run({
        input: { api_keys: [{ title: "Limits", type: "publishable", created_by: "" }] },
      })
      const ask = () => settle(api.post(`/store/v1/auth/otp/${step}`, {}, { headers: { "x-publishable-api-key": result[0].token } }))
      const statuses = await Promise.all(Array.from({ length: 60 }, ask))
      expect(statuses.filter((r) => r.status === 429)).toHaveLength(0)
      expect((await ask()).status).toBe(429)
    })

    it("counts every auth request per visitor", async () => {
      let refused = 0
      for (let i = 0; i < 100 && !refused; i++) {
        if ((await post("/auth/token/refresh")).status === 429) refused = i + 1
      }
      expect(refused).toBeGreaterThan(0)
    })
  },
})
