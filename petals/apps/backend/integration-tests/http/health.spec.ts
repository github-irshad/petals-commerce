import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

// First boot runs every Medusa migration on a fresh database, which can take a minute on CI.
jest.setTimeout(3 * 60 * 1000)

// Smoke test for the integration-test setup: boots Medusa against a
// throwaway database, then checks the server answers and the admin API
// refuses unauthenticated requests.
medusaIntegrationTestRunner({
  testSuite: ({ api }) => {
    describe("GET /health", () => {
      it("returns 200", async () => {
        const response = await api.get("/health")

        expect(response.status).toEqual(200)
      })
    })

    describe("Admin API without a session", () => {
      it("rejects the request with 401", async () => {
        const response = await api
          .get("/admin/custom")
          .catch((error: { response: { status: number } }) => error.response)

        expect(response.status).toEqual(401)
      })
    })
  },
})
