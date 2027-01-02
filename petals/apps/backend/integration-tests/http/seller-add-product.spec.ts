import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import sbmCatalogueLabReports from "../../src/migration-scripts/sbm-catalogue-lab-reports"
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
    let admin: { headers: Record<string, string> }

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      await sbmCatalogueLabReports({ container } as never)
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      for (const s of [a, b]) {
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Loom Street", city: "Kochi", state: "KL", pincode: "682002" })
      }
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))
    })

    it("gives the form its categories and fields, and saves HSN and the pick note", async () => {
      const { data } = await api.get("/seller/v1/catalogue", seller)
      expect(data.return_window_days).toBe(3)
      const skin = data.categories.find((c: { handle: string }) => c.handle === "skin-care")
      expect(skin.attribute_set).toMatchObject({ handle: "skin-care", requires_lab_report: true })
      expect(skin.attribute_set.attributes.find((a: { code: string }) => a.code === "skin_type")).toMatchObject({ is_required: true, type: "multi_select" })
      const womens = data.categories.find((c: { handle: string }) => c.handle === "womens-clothing")
      expect(womens.attribute_set.attributes.filter((a: { is_variant_axis: boolean }) => a.is_variant_axis).map((a: { code: string }) => a.code)).toEqual(["size", "colour"])

      const created = await api.post(
        "/seller/v1/products",
        {
          title: "Linen kurta",
          category_id: womens.id,
          hs_code: "6211",
          pick_note: "Breathes in Kochi heat",
          options: [{ title: "Size", values: ["S", "M"] }],
          variants: [
            { title: "S", options: { Size: "S" }, price: 1550, quantity: 4 },
            { title: "M", options: { Size: "M" }, price: 1550, quantity: 2 },
          ],
        },
        seller
      )
      const id = created.data.product.id
      const { data: p } = await api.get(`/admin/products/${id}?fields=hs_code,metadata`, admin)
      expect(p.product).toMatchObject({ hs_code: "6211", metadata: { seller_pick_note: "Breathes in Kochi heat" } })

      // A main category only groups its sub-categories; a product can't sit in it directly (EC-334).
      const main = data.categories.find((c: { handle: string }) => c.handle === "womens-wear").id
      const inMain = await api.post("/seller/v1/products", { title: "X", category_id: main, options: [{ title: "Size", values: ["S"] }], variants: [{ title: "S", options: { Size: "S" }, price: 1, quantity: 1 }] }, seller).catch(fail)
      expect([inMain.status, inMain.data.message]).toEqual([400, "Choose one of the shop's categories."])
      const moved = await api.post(`/seller/v1/products/${created.data.product.id}`, { category_id: main }, seller).catch(fail)
      expect([moved.status, moved.data.message]).toEqual([400, "Choose one of the shop's categories."])

      const badHsn = await api.post("/seller/v1/products", { title: "X", category_id: womens.id, hs_code: "62a", options: [{ title: "Size", values: ["S"] }], variants: [{ title: "S", options: { Size: "S" }, price: 1, quantity: 1 }] }, seller).catch(fail)
      expect(badHsn.status).toBe(400)
    })

    it("needs the category's required details before review; sellers set them on their own products", async () => {
      const { data } = await api.get("/seller/v1/catalogue", seller)
      const womens = data.categories.find((c: { handle: string }) => c.handle === "womens-clothing")
      const id = (
        await api.post(
          "/seller/v1/products",
          { title: "Linen kurta", category_id: womens.id, options: [{ title: "Size", values: ["S"] }], variants: [{ title: "S", options: { Size: "S" }, price: 1550, quantity: 4 }] },
          seller
        )
      ).data.product.id
      await declare(api, id, admin)
      const early = await api.post(`/seller/v1/products/${id}/submit`, {}, seller).catch(fail)
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("fabric")

      expect((await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Velvet" } }, seller).catch(fail)).status).toBe(400)
      expect((await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Linen" } }, other).catch(fail)).status).toBe(404)
      // Only codes from the category's set are accepted.
      expect((await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Linen", skin_type: ["Dry"] } }, seller).catch(fail)).status).toBe(400)
      await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Linen" } }, seller)
      expect((await api.get(`/seller/v1/products/${id}/attributes`, seller)).data.attributes.map((a: { code: string }) => a.code)).toContain("fabric")

      expect((await api.post(`/seller/v1/products/${id}/submit`, {}, seller)).data.listing.status).toBe("pending")
      // Locked while under review.
      expect((await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Cotton" } }, seller).catch(fail)).status).toBe(400)
      await api.post(`/admin/v1/products/${id}/listing/decision`, { action: "approve" }, admin)
      const live = await api.post(`/seller/v1/products/${id}/attributes`, { values: { fabric: "Cotton" } }, seller)
      expect(live.data.back_to_review).toBe(true)
    })
  },
})
