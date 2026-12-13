import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { declare } from "../helpers/declaration"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductsWorkflow, updateProductsWorkflow, updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"

jest.setTimeout(3 * 60 * 1000)

type Headers = { headers: Record<string, string> }
const fail = (error: { response: { status: number; data: { message: string } } }) => error.response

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

const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 40; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error("condition not reached")
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: Headers
    let otherSeller: Headers
    let admin: Headers
    let adminId: string
    let productId: string
    let otherProductId: string
    let variantId: string

    const status = async () => {
      const { data } = await getContainer()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "product", fields: ["status", "listing.status"], filters: { id: productId } })
      return { product: data[0].status as string, listing: (data[0].listing as { status: string }).status }
    }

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
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@kochi.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      otherSeller = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      adminId = adminUser.id
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))

      const product = (draft: string, sellerId: string) => ({
        input: {
          additional_data: { seller_id: sellerId },
          products: [
            {
              title: draft,
              status: ProductStatus.DRAFT,
              options: [{ title: "Size", values: ["Free"] }],
              variants: [{ title: "Free", options: { Size: "Free" }, prices: [{ amount: 2490, currency_code: "inr" }] }],
            },
          ],
        },
      })
      const { result: [p] } = await createProductsWorkflow(container).run(product("Kasavu saree", a.id))
      const { result: [q] } = await createProductsWorkflow(container).run(product("Leather tote", b.id))
      productId = p.id
      otherProductId = q.id
      variantId = p.variants[0].id
      await declare(api, productId, admin)
    })

    it("draft → pending → sent back (seller sees why) → resubmitted → live", async () => {
      expect(await status()).toEqual({ product: "draft", listing: "draft" })

      // Approving a draft isn't allowed: it must be submitted first.
      const early = await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "approve" }, admin).catch(fail)
      expect(early.status).toBe(400)

      await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)
      expect(await status()).toEqual({ product: "proposed", listing: "pending" })

      const queue = await api.get("/admin/v1/listings", admin)
      expect(queue.data.listings.map((l: { product: { id: string } }) => l.product.id)).toEqual([productId])
      expect(queue.data.listings[0].product.seller.display_name).toBe("Kochi Looms")

      const noReason = await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "send_back" }, admin).catch(fail)
      expect(noReason.status).toBe(400)
      await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "send_back", reason: "Photos are too dark." }, admin)
      expect(await status()).toEqual({ product: "rejected", listing: "sent_back" })

      const mine = await api.get("/seller/v1/products", seller)
      expect(mine.data.products[0].listing).toMatchObject({ status: "sent_back", sent_back_reason: "Photos are too dark." })

      await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "approve" }, admin)
      expect(await status()).toEqual({ product: "published", listing: "live" })

      const history = await api.get(`/admin/v1/products/${productId}/listing`, admin)
      expect(history.data.listing.reviews.map((r: { decision: string }) => r.decision)).toEqual([
        "approved", "submitted", "sent_back", "submitted",
      ])
      expect(history.data.listing.reviewed_by).toBe(adminId)
      expect(history.data.listing.approved_price_snapshot).toEqual({ [variantId]: { inr: 2490 } })
    })

    it("sends a live product back to review when a price moves more than 30%", async () => {
      await api.post(`/seller/v1/products/${productId}/submit`, {}, seller)
      await api.post(`/admin/v1/products/${productId}/listing/decision`, { action: "approve" }, admin)
      const container = getContainer()

      // +20%: stays live.
      await updateProductVariantsWorkflow(container).run({
        input: { selector: { id: variantId }, update: { prices: [{ amount: 2990, currency_code: "inr" }] } },
      })
      await new Promise((r) => setTimeout(r, 1500))
      expect((await status()).listing).toBe("live")

      // +60%: back to review and off the store.
      await updateProductVariantsWorkflow(container).run({
        input: { selector: { id: variantId }, update: { prices: [{ amount: 3990, currency_code: "inr" }] } },
      })
      await waitFor(async () => (await status()).listing === "pending")
      expect(await status()).toEqual({ product: "proposed", listing: "pending" })
    })

    it("puts the status back when a product is published outside the review queue", async () => {
      await updateProductsWorkflow(getContainer()).run({ input: { selector: { id: productId }, update: { status: ProductStatus.PUBLISHED } } })
      await waitFor(async () => (await status()).product === "draft")
      expect((await status()).listing).toBe("draft")
    })

    it("keeps sellers to their own products, and admins to admin routes", async () => {
      const other = await api.post(`/seller/v1/products/${otherProductId}/submit`, {}, seller).catch(fail)
      expect(other.status).toBe(404)
      const sellerOnAdmin = await api.get("/admin/v1/listings", otherSeller).catch(fail)
      expect(sellerOnAdmin.status).toBe(401)
      const deact = await api.post(`/seller/v1/products/${productId}/deactivate`, {}, seller).catch(fail)
      expect(deact.status).toBe(400) // a draft can't be deactivated
    })
  },
})
