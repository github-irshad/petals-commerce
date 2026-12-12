import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"

jest.setTimeout(3 * 60 * 1000)

const fail = (error: { response: { status: number; data: { message: string } } }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let admin: { headers: Record<string, string> }
    let seller: { headers: Record<string, string> }
    let a: string, b: string, gone: string

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const token = async (type: string, actorId: string, email: string) => {
        const identity = await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
        return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: actorId, actor_type: type, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }
      }
      const created = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
        { handle: "gone-shop", display_name: "Gone Shop", status: "suspended" },
      ])
      ;[a, b, gone] = created.map((s) => s.id)
      const [u] = await sellers.createSellerUsers([{ email: "a@kochi.test", seller_id: a, status: "active", email_verified_at: new Date() }])
      seller = await token(SELLER_ACTOR, u.id, "a@kochi.test")
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = await token("user", adminUser.id, "mike@test.local")
    })

    it("finds sellers by name for the picker", async () => {
      const { data } = await api.get("/admin/v1/sellers?q=jaip", admin)
      expect(data.sellers.map((s: { id: string }) => s.id)).toEqual([b])
    })

    it("creates a product for a chosen seller and moves it to another", async () => {
      const { data } = await api.post(
        "/admin/products",
        {
          title: "Kasavu saree",
          status: "draft",
          options: [{ title: "Size", values: ["One size"] }],
          variants: [{ title: "One size", options: { Size: "One size" }, prices: [{ currency_code: "inr", amount: 2490 }] }],
          additional_data: { seller_id: a },
        },
        admin
      )
      const id = data.product.id
      expect((await api.get(`/admin/v1/products/${id}/seller`, admin)).data.seller).toMatchObject({ id: a, display_name: "Kochi Looms" })

      const moved = await api.post(`/admin/v1/products/${id}/seller`, { seller_id: b }, admin)
      expect(moved.data.seller.id).toBe(b)
      // The old seller no longer sees it.
      expect((await api.get(`/seller/v1/products/${id}`, seller).catch(fail)).status).toBe(404)

      const suspended = await api.post(`/admin/v1/products/${id}/seller`, { seller_id: gone }, admin).catch(fail)
      expect(suspended.status).toBe(400)
      expect((await api.get(`/admin/v1/products/${id}/seller`, admin)).data.seller.id).toBe(b)

      expect((await api.post(`/admin/v1/products/prod_missing/seller`, { seller_id: a }, admin).catch(fail)).status).toBe(404)
      expect((await api.post(`/admin/v1/products/${id}/seller`, { seller_id: "nope" }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/products/${id}/seller`, { seller_id: a }, seller).catch(fail)).status).toBe(401)
    })
  },
})
