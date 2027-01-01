import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"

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
    let admin: { headers: Record<string, string> }
    let productId: string
    let variantId: string

    const FULL = () => ({
      generic_name: "Cotton saree",
      manufacturer: { name: "Kochi Looms Pvt Ltd", address: "12 Loom Street, Kochi 682002" },
      country_of_origin: "IN",
      net_quantity: { value: 1, unit: "piece" },
      consumer_care: { name: "Kochi Looms care", phone: "9847012345", email: "care@kochi.test", address: "12 Loom Street, Kochi" },
      mrp: { [variantId]: 2990 },
    })

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) =>
        (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      await sellers.createSellerAddresses({ seller_id: a.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))
      const [cat] = await container.resolve(Modules.PRODUCT).createProductCategories([{ name: "Sarees", handle: "sarees", is_active: true }])
      const { data } = await api.post(
        "/seller/v1/products",
        {
          title: "Kasavu saree",
          category_id: cat.id,
          options: [{ title: "Size", values: ["Free"] }],
          variants: [{ title: "Free", options: { Size: "Free" }, price: 2490, quantity: 3 }],
        },
        seller
      )
      productId = data.product.id
      variantId = (await api.get(`/seller/v1/products/${productId}`, seller)).data.product.variants[0].id
    })

    it("blocks review until the legal details are complete", async () => {
      const early = await api.post(`/seller/v1/products/${productId}/submit`, {}, seller).catch(fail)
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("Legal details missing")

      // Codes that aren't a country, and warranty text (EC-285)
      for (const country_of_origin of ["ZZ", "QQ", "IND"]) expect((await api.post(`/seller/v1/products/${productId}/declaration`, { country_of_origin }, seller).catch(fail)).status).toBe(400)
      expect((await api.post(`/seller/v1/products/${productId}/declaration`, { warranty: "<b>1 year</b>" }, seller).catch(fail)).status).toBe(400)
      expect((await api.post(`/seller/v1/products/${productId}/declaration`, { warranty: "No warranty" }, seller)).data.declaration.warranty).toBe("No warranty")

      const partial = await api.post(`/seller/v1/products/${productId}/declaration`, { generic_name: "Cotton saree", country_of_origin: "cn" }, seller)
      expect(partial.data.declaration.country_of_origin).toBe("CN")
      expect(partial.data.missing.join(" ")).toContain("importer")
      expect(partial.data.missing.join(" ")).toContain("MRP")

      const full = await api.post(`/seller/v1/products/${productId}/declaration`, FULL(), seller)
      expect(full.data.missing).toEqual([])
      expect((await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)).data.listing.status).toBe("pending")
      // Locked while under review.
      expect((await api.post(`/seller/v1/products/${productId}/declaration`, { generic_name: "Silk saree" }, seller).catch(fail)).status).toBe(400)
    })

    it("keeps MRP at or above the selling price, for the product's own variants", async () => {
      const low = await api.post(`/seller/v1/products/${productId}/declaration`, { ...FULL(), mrp: { [variantId]: 1990 } }, seller).catch(fail)
      expect(low.status).toBe(400)
      expect(low.data.message).toContain("can't be below the selling price")
      const foreign = await api.post(`/seller/v1/products/${productId}/declaration`, { ...FULL(), mrp: { variant_someoneelse: 3000 } }, seller).catch(fail)
      expect(foreign.status).toBe(400)
      await api.post(`/seller/v1/products/${productId}/declaration`, FULL(), seller)
      const over = await api.post(`/seller/v1/products/${productId}/variants/${variantId}`, { price: 3500 }, seller).catch(fail)
      expect(over.status).toBe(400)
      expect(over.data.message).toContain("above the MRP")
      expect((await api.post(`/seller/v1/products/${productId}/variants/${variantId}`, { price: 2790 }, seller)).status).toBe(200)
    })

    it("sends a live product back to review when its legal details change; admins can fill them", async () => {
      await api.post(`/admin/v1/products/${productId}/declaration`, FULL(), admin)
      expect((await api.get(`/admin/v1/products/${productId}/declaration`, admin)).data.missing).toEqual([])
      await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "approve" }, admin)
      const change = await api.post(`/seller/v1/products/${productId}/declaration`, { net_quantity: { value: 2, unit: "piece" } }, seller)
      expect(change.data.back_to_review).toBe(true)
      expect((await api.get(`/admin/v1/products/${productId}/listing`, admin)).data.listing.status).toBe("pending")

      expect((await api.get(`/seller/v1/products/${productId}/declaration`, other).catch(fail)).status).toBe(404)
      expect((await api.post(`/seller/v1/products/${productId}/declaration`, { generic_name: "x" }, other).catch(fail)).status).toBe(404)
      const html = await api.post(`/seller/v1/products/${productId}/declaration`, { generic_name: "<b>x</b>" }, seller).catch(fail)
      expect(html.status).toBe(400)
    })
  },
})
