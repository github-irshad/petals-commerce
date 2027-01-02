import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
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
    let store: { headers: Record<string, string> }
    let cats: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      const { data: keys } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "api_key",
        fields: ["token", "sales_channels.brand_config.id"],
        filters: { type: "publishable" },
      })
      store = { headers: { "x-publishable-api-key": keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!.token } }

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
      const categories = await container.resolve(Modules.PRODUCT).listProductCategories({ handle: ["womens-clothing", "bags"] })
      cats = Object.fromEntries(categories.map((c) => [c.handle, c.id]))
    })

    const create = async (who: { headers: Record<string, string> }, title: string, category: string) =>
      (
        await api.post(
          "/seller/v1/products",
          { title, category_id: cats[category], options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" }, price: 1990, quantity: 5 }] },
          who
        )
      ).data.product.id as string
    const goLive = async (id: string, who = seller) => {
      await declare(api, id, admin)
      await details(id)
      await api.post(`/seller/v1/products/${id}/submit`, {}, who)
      await api.post(`/admin/v1/products/${id}/listing/decision`, { action: "approve" }, admin)
    }
    // Required details for the category (#109): fabric for clothing, material for bags.
    const details = async (id: string) => {
      const { data } = await api.get(`/admin/v1/products/${id}/attributes`, admin)
      const values = data.attribute_set.handle === "bags" ? { suitable_for: ["Women"], material: "Leather" } : { fabric: "Linen" }
      await api.post(`/admin/v1/products/${id}/attributes`, { values }, admin)
    }
    const brand = (id: string, name: string | null, who = seller) => api.post(`/seller/v1/products/${id}/brand`, { name }, who)

    it("lets sellers set a brand, shares it across spellings and shows it in the shop", async () => {
      const kurta = await create(seller, "Linen kurta", "womens-clothing")
      const top = await create(seller, "Cotton top", "womens-clothing")
      const bag = await create(other, "Leather tote", "bags")

      expect((await brand(kurta, "Fabindia")).data.brand).toEqual({ name: "Fabindia", handle: "fabindia" })
      // Same brand, different spelling: reuses the first one's name.
      expect((await brand(top, "FabIndia ")).data.brand).toEqual({ name: "Fabindia", handle: "fabindia" })
      await brand(bag, "Hidesign", other)
      for (const [id, who] of [[kurta, seller], [top, seller], [bag, other]] as const) await goLive(id, who)

      const list = (await api.get("/store/v1/products?brand=fabindia&sort=newest", store)).data
      expect(list.products.map((p: { title: string }) => p.title).sort()).toEqual(["Cotton top", "Linen kurta"])
      expect(list.products[0].brand).toBe("Fabindia")

      const all = (await api.get("/store/v1/brands", store)).data.brands
      expect(all).toEqual([
        { name: "Fabindia", handle: "fabindia", product_count: 2 },
        { name: "Hidesign", handle: "hidesign", product_count: 1 },
      ])
      const inBags = (await api.get(`/store/v1/brands?category_id=${cats.bags}`, store)).data.brands
      expect(inBags.map((b: { handle: string }) => b.handle)).toEqual(["hidesign"])
      // Search looks at brands too, also with a mistake in it (EC-337).
      for (const q of ["hidesign", "hidesing tote"]) expect((await api.get(`/store/v1/products?q=${encodeURIComponent(q)}`, store)).data.products.map((p: { id: string }) => p.id)).toEqual([bag])

      const page = (await api.get(`/store/v1/products/${kurta}/curation`, store)).data
      expect(page.brand).toEqual({ name: "Fabindia", handle: "fabindia" })

      // A live product's brand change goes back to review, and back again works.
      const changed = await brand(kurta, "Raw Mango")
      expect(changed.data.back_to_review).toBe(true)
      expect((await api.get(`/admin/v1/products/${kurta}/listing`, admin)).data.listing.status).toBe("pending")
      await api.post(`/admin/v1/products/${kurta}/listing/decision`, { action: "approve" }, admin)
      expect((await brand(kurta, "Fabindia")).data.brand.handle).toBe("fabindia")
      // Unchanged name: no review.
      await api.post(`/admin/v1/products/${kurta}/listing/decision`, { action: "approve" }, admin)
      expect((await brand(kurta, "fabindia")).data.back_to_review).toBe(false)
    })

    it("refuses bad names, other sellers and pending products; admins can set and clear", async () => {
      const kurta = await create(seller, "Linen kurta", "womens-clothing")
      expect((await brand(kurta, "").catch(fail)).status).toBe(400)
      expect((await brand(kurta, "<script>").catch(fail)).status).toBe(400)
      expect((await brand(kurta, "x".repeat(61)).catch(fail)).status).toBe(400)
      expect((await api.post(`/seller/v1/products/${kurta}/brand`, { name: "A", extra: 1 }, seller).catch(fail)).status).toBe(400)
      expect((await brand(kurta, "Fabindia", other).catch(fail)).status).toBe(404)

      await declare(api, kurta, admin)
      await details(kurta)
      await api.post(`/seller/v1/products/${kurta}/submit`, {}, seller)
      expect((await brand(kurta, "Fabindia").catch(fail)).status).toBe(400)

      expect((await api.post(`/admin/v1/products/${kurta}/brand`, { name: "Anokhi" }, admin)).data.brand.name).toBe("Anokhi")
      expect((await api.post(`/admin/v1/products/${kurta}/brand`, { name: null }, admin)).data.brand).toBeNull()
      expect((await api.get(`/admin/v1/products/${kurta}/brand`, admin)).data.brand).toBeNull()
      expect((await api.get("/store/v1/products?brand=BAD!", store).catch(fail)).status).toBe(400)
    })
  },
})
