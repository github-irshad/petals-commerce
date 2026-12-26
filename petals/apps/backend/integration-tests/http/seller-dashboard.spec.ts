import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import policySellerAgreementV1 from "../../src/migration-scripts/policy-seller-agreement-v1"
import { declare } from "../helpers/declaration"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

function tokenFor(container: MedusaContainer, actorType: string, actorId: string, identityId: string) {
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return {
    headers: {
      authorization: `Bearer ${generateJwtToken(
        { actor_id: actorId, actor_type: actorType, auth_identity_id: identityId, app_metadata: {} },
        { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
      )}`,
    },
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let pendingSeller: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let sellerId: string
    let catId: string

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b, c] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", city: "Kochi", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
        { handle: "new-shop", display_name: "New shop", status: "submitted" },
      ])
      sellerId = a.id
      for (const s of [a, b]) {
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
      }
      const [ua, ub, uc] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
        { email: "c@new.test", seller_id: c.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      pendingSeller = tokenFor(container, SELLER_ACTOR, uc.id, await identity(uc.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))
      const [cat] = await container.resolve(Modules.PRODUCT).createProductCategories([{ name: "Sarees", handle: "sarees", is_active: true }])
      catId = cat.id
    })

    const create = async (who: { headers: Record<string, string> }, title: string, quantity: number) =>
      (
        await api.post(
          "/seller/v1/products",
          { title, category_id: catId, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, price: 2490, quantity }] },
          who
        )
      ).data.product.id as string
    const goLive = async (id: string) => {
      await declare(api, id, admin)
      await api.post(`/seller/v1/products/${id}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${id}/listing/decision`, { action: "approve" }, admin)
    }

    it("shows only this seller's numbers and what needs doing", async () => {
      const empty = (await api.get("/seller/v1/dashboard", seller)).data.dashboard
      expect(empty.seller).toEqual({ name: "Kochi Looms", city: "Kochi", status: "approved" })
      expect(empty.products.total).toBe(0)
      expect(empty.todos).toEqual([])
      expect(empty).toMatchObject({ orders: { new: 0, to_pack: 0, ready_to_ship: 0, shipped: 0, returns: 0, cancelled: 0 }, returns: { to_review: 0, in_progress: 0, closed: 0 }, next_payout: null, standards: expect.arrayContaining([expect.objectContaining({ key: "late_dispatch", rate: null, state: "none", target: 2 })]) })

      const low = await create(seller, "Kasavu saree", 2)
      const plenty = await create(seller, "Silk saree", 40)
      const back = await create(seller, "Linen saree", 10)
      await create(seller, "Draft saree", 5)
      await create(other, "Other seller's bag", 1)
      await goLive(low)
      await goLive(plenty)
      await declare(api, back, admin)
      await api.post(`/seller/v1/products/${back}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${back}/listing/decision`, { action: "send_back", reason: "Photos are too dark." }, admin)

      const d = (await api.get("/seller/v1/dashboard", seller)).data.dashboard
      expect(d.products).toMatchObject({ total: 4, live: 2, sent_back: 1, draft: 1, pending: 0 })
      expect(d.todos.map((t: { kind: string }) => t.kind)).toEqual(["sent_back", "low_stock", "package_size", "drafts"])
      expect(d.todos[0]).toMatchObject({ title: 'Mike sent back "Linen saree"', text: "Photos are too dark.", product_id: back })
      expect(d.todos[1]).toMatchObject({ title: "Only 2 left: Kasavu saree", product_id: low })
      expect(d.todos[2].title).toBe("Add package weight and size to 2 products")
      expect(d.todos[3].title).toBe("1 draft not sent for review")

      // The other seller sees only their own.
      const o = (await api.get("/seller/v1/dashboard", other)).data.dashboard
      expect(o.products.total).toBe(1)
      expect(JSON.stringify(o)).not.toContain("saree")
    })

    it("asks for the updated agreement, and is closed to unapproved sellers and shoppers", async () => {
      await policySellerAgreementV1({ container: getContainer() } as never)
      const d = (await api.get("/seller/v1/dashboard", seller)).data.dashboard
      expect(d.todos[0]).toMatchObject({ kind: "agreement", urgent: true })

      expect((await api.get("/seller/v1/dashboard", pendingSeller).catch(fail)).status).toBe(403)
      expect((await api.get("/seller/v1/dashboard").catch(fail)).status).toBe(401)
      expect((await api.get("/seller/v1/dashboard", admin).catch(fail)).status).toBe(401)
    })
  },
})
