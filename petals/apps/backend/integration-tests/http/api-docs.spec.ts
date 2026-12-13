import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

jest.setTimeout(60 * 1000)

type Res = { status: number; data: unknown; headers: Record<string, string> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api }) => {
    afterEach(() => {
      delete process.env.API_DOCS_ENABLED
    })

    it("serves the Swagger page and the spec on a developer's machine", async () => {
      const page = await api.get("/docs")
      expect(page.headers["content-type"]).toContain("text/html")
      expect(page.headers["content-security-policy"]).toContain("script-src 'self' https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0/")
      expect(String(page.data)).toContain('integrity="sha384-')
      const spec = await api.get("/docs/openapi.json")
      expect((spec.data as { openapi: string }).openapi).toMatch(/^3\./)
      expect(Object.keys((spec.data as { paths: object }).paths)).toContain("/store/v1/products")
    })

    it("is off when turned off", async () => {
      process.env.API_DOCS_ENABLED = "false"
      expect((await api.get("/docs").catch(fail)).status).toBe(404)
      expect((await api.get("/docs/openapi.json").catch(fail)).status).toBe(404)
    })
  },
})
