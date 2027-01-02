import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import sbmCatalogueBatches from "../../src/migration-scripts/sbm-catalogue-batches"
import batchShelfLife from "../../src/jobs/batch-shelf-life"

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

const month = (offset: number) => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + offset)
  return d.toISOString().slice(0, 7)
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let skinCat: string
    let shirtCat: string

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      await sbmCatalogueBatches({ container } as never)
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kerala-botanics", display_name: "Kerala Botanics", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      for (const s of [a, b]) {
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Spice Road", city: "Kochi", state: "KL", pincode: "682002" })
      }
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@botanics.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const cats = await container.resolve(Modules.PRODUCT).listProductCategories({ handle: ["skin-care", "womens-clothing"] })
      skinCat = cats.find((c) => c.handle === "skin-care")!.id
      shirtCat = cats.find((c) => c.handle === "womens-clothing")!.id
    })

    const createOil = async (quantity = 0) =>
      api.post(
        "/seller/v1/products",
        { title: "Kumkumadi face oil", category_id: skinCat, options: [{ title: "Size", values: ["30 ml"] }], variants: [{ title: "30 ml", options: { Size: "30 ml" }, price: 1450, quantity }] },
        seller
      )
    const stock = async (id: string) => (await api.get(`/seller/v1/products?q=${encodeURIComponent("face oil")}`, seller)).data.products.find((p: { id: string }) => p.id === id)

    it("counts stock by batch, ships the earliest expiry first and holds back short-dated batches", async () => {
      expect((await createOil(5).catch(fail)).status).toBe(400) // stock comes from batches
      const id = (await createOil()).data.product.id
      const view = (await api.get(`/seller/v1/products/${id}/batches`, seller)).data
      expect(view).toMatchObject({ tracks_batches: true, min_shelf_life_months: 6 })
      const variantId = view.variants[0].id
      const add = (body: object, who = seller) => api.post(`/seller/v1/products/${id}/variants/${variantId}/batches`, body, who)

      await add({ batch_number: "B2611", made_on: month(-1), best_before: month(22), quantity: 48 })
      await add({ batch_number: "B2603", made_on: month(-9), best_before: month(14), quantity: 60 })
      const last = await add({ batch_number: "B2502", made_on: month(-21), best_before: month(4), quantity: 12 })
      const v = last.data.variants[0]
      expect(v.batches.map((b: { batch_number: string }) => b.batch_number)).toEqual(["B2502", "B2603", "B2611"])
      expect(v.batches.map((b: { status: string }) => b.status)).toEqual(["off_sale", "live", "live"])
      expect(v.batches.find((b: { ships_next: boolean }) => b.ships_next).batch_number).toBe("B2603")
      expect(v).toMatchObject({ on_sale: 108, held_back: 12 })

      const p = await stock(id)
      expect(p.tracks_batches).toBe(true)
      expect(p.variants[0].stock).toBe(108)

      // Stock is only changed through batches.
      expect((await api.post(`/seller/v1/products/${id}/variants/${variantId}`, { quantity: 500 }, seller).catch(fail)).status).toBe(400)
      // Same batch twice, bad dates, other sellers.
      expect((await add({ batch_number: "B2611", made_on: month(-1), best_before: month(22), quantity: 1 }).catch(fail)).status).toBe(400)
      expect((await add({ batch_number: "X1", made_on: month(2), best_before: month(22), quantity: 1 }).catch(fail)).status).toBe(400)
      expect((await add({ batch_number: "X2", made_on: month(-1), best_before: month(-2), quantity: 1 }).catch(fail)).status).toBe(400)
      expect((await add({ batch_number: "X3", made_on: month(-1), best_before: month(20), quantity: 1 }, other).catch(fail)).status).toBe(404)

      const b2603 = v.batches.find((b: { batch_number: string }) => b.batch_number === "B2603").id
      const corrected = await api.post(`/seller/v1/products/${id}/batches/${b2603}`, { quantity: 50 }, seller)
      expect(corrected.data.variants[0].on_sale).toBe(98)
      const recalled = await api.post(`/seller/v1/products/${id}/batches/${b2603}`, { recall: true }, seller)
      expect(recalled.data.variants[0].on_sale).toBe(48)
      expect((await stock(id)).variants[0].stock).toBe(48)
      expect((await api.post(`/seller/v1/products/${id}/batches/${b2603}`, { quantity: 1 }, seller).catch(fail)).status).toBe(400)
      expect((await api.post(`/seller/v1/products/${id}/batches/${b2603}`, { quantity: 1 }, other).catch(fail)).status).toBe(404)
    })

    it("only applies to categories that count by batch; the daily job moves batches off sale", async () => {
      const shirt = (
        await api.post(
          "/seller/v1/products",
          { title: "Linen kurta", category_id: shirtCat, options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" }, price: 1550, quantity: 3 }] },
          seller
        )
      ).data.product.id
      const sv = (await api.get(`/seller/v1/products/${shirt}/batches`, seller)).data.variants[0].id
      expect((await api.post(`/seller/v1/products/${shirt}/variants/${sv}/batches`, { batch_number: "A1", made_on: month(-1), best_before: month(20), quantity: 1 }, seller).catch(fail)).status).toBe(400)

      const id = (await createOil()).data.product.id
      const variantId = (await api.get(`/seller/v1/products/${id}/batches`, seller)).data.variants[0].id
      await api.post(`/seller/v1/products/${id}/variants/${variantId}/batches`, { batch_number: "B1", made_on: month(-3), best_before: month(7), quantity: 10 }, seller)
      expect((await stock(id)).variants[0].stock).toBe(10)

      // Two months on, B1 has under 6 months left: the job takes it off sale.
      jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "setTimeout", "setInterval", "queueMicrotask"], now: new Date(Date.now() + 62 * 24 * 3600 * 1000) })
      try {
        await batchShelfLife(getContainer())
      } finally {
        jest.useRealTimers()
      }
      const after = (await api.get(`/seller/v1/products/${id}/batches`, seller)).data.variants[0]
      expect(after.batches[0].status).toBe("off_sale")
      expect((await stock(id)).variants[0].stock).toBe(0)
    })
  },
})
