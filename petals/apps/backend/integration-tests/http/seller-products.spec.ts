import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { declare } from "../helpers/declaration"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import SellerStockLocationLink from "../../src/links/seller-stock-location"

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
    let sellerId: string
    let categoryId: string

    const PRODUCT = () => ({
      title: "Kasavu saree",
      description: "Handwoven cotton with a gold border.",
      category_id: categoryId,
      options: [
        { title: "Size", values: ["Free"] },
        { title: "Colour", values: ["Gold", "Silver"] },
      ],
      variants: [
        { title: "Free / Gold", sku: "KS-GOLD", options: { Size: "Free", Colour: "Gold" }, price: 2490, quantity: 5 },
        { title: "Free / Silver", options: { Size: "Free", Colour: "Silver" }, price: 2490, quantity: 0 },
      ],
    })

    beforeEach(async () => {
      const container = getContainer()
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) =>
        (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", state: "KL", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", state: "RJ", status: "approved" },
      ])
      sellerId = a.id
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
      categoryId = cat.id
    })

    it("creates a draft with variants, prices and stock at the seller's own location", async () => {
      const created = await api.post("/seller/v1/products", PRODUCT(), seller)
      expect(created.status).toBe(201)
      const id = created.data.product.id

      const { data } = await api.get(`/seller/v1/products/${id}`, seller)
      expect(data.product).toMatchObject({ title: "Kasavu saree", status: "draft", categories: [{ name: "Sarees" }] })
      const byTitle = Object.fromEntries(data.product.variants.map((v: any) => [v.title, v]))
      expect(byTitle["Free / Gold"]).toMatchObject({ sku: "KS-GOLD", stock: { stocked: 5, reserved: 0 } })
      expect(byTitle["Free / Silver"].stock.stocked).toBe(0)
      expect(byTitle["Free / Gold"].prices[0]).toMatchObject({ amount: 2490, currency_code: "inr" })

      const { data: links } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: SellerStockLocationLink.entryPoint,
        fields: ["stock_location.name"],
        filters: { seller_id: sellerId },
      })
      expect(links.map((l: any) => l.stock_location.name)).toEqual(["Kochi Looms – pickup"])
      expect((await api.get(`/seller/v1/products/${id}`, other).catch(fail)).status).toBe(404)
    })

    it("refuses bad input", async () => {
      const html = await api.post("/seller/v1/products", { ...PRODUCT(), title: "<b>Saree</b>" }, seller).catch(fail)
      expect(html.status).toBe(400)
      const combo = PRODUCT()
      combo.variants[1].options.Colour = "Blue"
      expect((await api.post("/seller/v1/products", combo, seller).catch(fail)).status).toBe(400)
      const dupe = PRODUCT()
      dupe.variants[1].options.Colour = "Gold"
      expect((await api.post("/seller/v1/products", dupe, seller).catch(fail)).status).toBe(400)
      const cat = await api.post("/seller/v1/products", { ...PRODUCT(), category_id: "pcat_nope" }, seller).catch(fail)
      expect(cat.status).toBe(400)
      const extra = await api.post("/seller/v1/products", { ...PRODUCT(), status: "published" }, seller).catch(fail)
      expect(extra.status).toBe(400)
    })

    it("edits details and stock; editing a live product sends it back to review", async () => {
      const id = (await api.post("/seller/v1/products", PRODUCT(), seller)).data.product.id
      const draftEdit = await api.post(`/seller/v1/products/${id}`, { subtitle: "Handloom" }, seller)
      expect(draftEdit.data.back_to_review).toBe(false)

      await declare(api, id, admin)
      await api.post(`/seller/v1/products/${id}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${id}/listing/decision`, { action: "approve" }, admin)
      const liveEdit = await api.post(`/seller/v1/products/${id}`, { title: "Kasavu set saree" }, seller)
      expect(liveEdit.data.back_to_review).toBe(true)
      const history = await api.get(`/admin/v1/products/${id}/listing`, admin)
      expect(history.data.listing.status).toBe("pending")
      expect(history.data.listing.reviews[0].decision).toBe("edited")

      // While under review nothing the reviewer sees can change; stock can.
      const pendingEdit = await api.post(`/seller/v1/products/${id}`, { title: "Swapped" }, seller).catch(fail)
      expect(pendingEdit.status).toBe(400)
      const pendingVariant = (await api.get(`/seller/v1/products/${id}`, seller)).data.product.variants[0]
      expect((await api.post(`/seller/v1/products/${id}/variants/${pendingVariant.id}`, { price: 99 }, seller).catch(fail)).status).toBe(400)

      const detail = (await api.get(`/seller/v1/products/${id}`, seller)).data.product
      const gold = detail.variants.find((v: any) => v.title === "Free / Gold")
      await api.post(`/seller/v1/products/${id}/variants/${gold.id}`, { quantity: 7 }, seller)
      const after = (await api.get(`/seller/v1/products/${id}`, seller)).data.product.variants.find((v: any) => v.id === gold.id)
      expect(after).toMatchObject({ sku: "KS-GOLD", stock: { stocked: 7 } })

      expect((await api.post(`/seller/v1/products/${id}/variants/${gold.id}`, { quantity: 1 }, other).catch(fail)).status).toBe(404)
      expect((await api.post(`/seller/v1/products/${id}`, { title: "x" }, other).catch(fail)).status).toBe(404)
      expect((await api.post(`/seller/v1/products/${id}/variants/variant_nope`, { quantity: 1 }, seller).catch(fail)).status).toBe(404)
    })

    it("deletes only products that aren't live or waiting for review", async () => {
      const id = (await api.post("/seller/v1/products", PRODUCT(), seller)).data.product.id
      await declare(api, id, admin)
      await api.post(`/seller/v1/products/${id}/submit`, {}, seller)
      expect((await api.delete(`/seller/v1/products/${id}`, seller).catch(fail)).status).toBe(400)
      await api.post(`/seller/v1/products/${id}/deactivate`, {}, seller)
      expect((await api.delete(`/seller/v1/products/${id}`, other).catch(fail)).status).toBe(404)
      expect((await api.delete(`/seller/v1/products/${id}`, seller)).data.deleted).toBe(true)
      expect((await api.get(`/seller/v1/products/${id}`, seller).catch(fail)).status).toBe(404)
    })
  },
})
