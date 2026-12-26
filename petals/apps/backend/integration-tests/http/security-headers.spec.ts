import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api }) => {
    it("sends security headers on every answer, errors and refusals too, and no allowed origin to strangers (#50)", async () => {
      for (const path of ["/health", "/store/products", "/admin/orders", "/seller/v1/dashboard", "/nowhere"]) {
        const { headers } = await api.get(path, { validateStatus: () => true, headers: { origin: "https://evil.example" } })
        expect(headers).toMatchObject({ "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" })
        expect(headers["content-security-policy"]).toContain("default-src 'none'")
        expect(headers["access-control-allow-origin"]).toBeUndefined()
        expect(headers["x-powered-by"]).toBeUndefined()
      }
    })
  },
})
