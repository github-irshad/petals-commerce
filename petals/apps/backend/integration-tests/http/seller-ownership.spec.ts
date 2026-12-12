import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  generateJwtToken,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createProductsWorkflow, createStockLocationsWorkflow } from "@medusajs/medusa/core-flows"
import { SELLER_MODULE } from "../../src/modules/seller"
import type SellerModuleService from "../../src/modules/seller/service"
import { SELLER_ACTOR } from "../../src/lib/seller-context"

jest.setTimeout(3 * 60 * 1000)

type Headers = { headers: Record<string, string> }
const fail = (error: { response: { status: number } }) => error.response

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
    let sellerA: Headers
    let sellerB: Headers
    let disabledUser: Headers
    let invitedUser: Headers
    let draftSeller: Headers
    let admin: Headers
    let productA: string
    let productB: string

    beforeEach(async () => {
      const container = getContainer()
      const link = container.resolve(ContainerRegistrationKeys.LINK)
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)

      const [a, b] = await sellers.createSellers([
        { handle: "kochi-looms", display_name: "Kochi Looms", state: "KL", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", state: "RJ", status: "approved" },
      ])
      const draft = await sellers.createSellers({ handle: "new-seller", display_name: "New seller" })
      const [userA, userB, userOff, userInvited, userDraft] = await sellers.createSellerUsers([
        { email: "a@kochilooms.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipurleather.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
        { email: "old@kochilooms.test", seller_id: a.id, status: "disabled" },
        { email: "new@kochilooms.test", seller_id: a.id, status: "invited" },
        { email: "owner@newseller.test", seller_id: draft.id, status: "active", email_verified_at: new Date() },
      ])
      const identity = async (email: string) =>
        (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id

      sellerA = tokenFor(container, SELLER_ACTOR, userA.id, await identity(userA.email))
      sellerB = tokenFor(container, SELLER_ACTOR, userB.id, await identity(userB.email))
      disabledUser = tokenFor(container, SELLER_ACTOR, userOff.id, await identity(userOff.email))
      invitedUser = tokenFor(container, SELLER_ACTOR, userInvited.id, await identity(userInvited.email))
      draftSeller = tokenFor(container, SELLER_ACTOR, userDraft.id, await identity(userDraft.email))

      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("admin@test.local"))

      // Created with seller A, then the second one moved to seller B below.
      const { result: products } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: a.id },
          products: [
            { title: "Kasavu saree", status: ProductStatus.DRAFT, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, prices: [] }] },
            { title: "Leather tote", status: ProductStatus.DRAFT, options: [{ title: "Size", values: ["One"] }], variants: [{ title: "One", options: { Size: "One" }, prices: [] }] },
          ],
        },
      })
      productA = products[0].id
      productB = products[1].id
      await link.dismiss({
        [SELLER_MODULE]: { seller_id: a.id },
        [Modules.PRODUCT]: { product_id: productB },
      })

      const { result: locations } = await createStockLocationsWorkflow(container).run({
        input: { locations: [{ name: "Kochi pickup" }, { name: "Jaipur pickup" }] },
      })

      await link.create([
        { [SELLER_MODULE]: { seller_id: b.id }, [Modules.PRODUCT]: { product_id: productB } },
        { [SELLER_MODULE]: { seller_id: a.id }, [Modules.STOCK_LOCATION]: { stock_location_id: locations[0].id } },
        { [SELLER_MODULE]: { seller_id: b.id }, [Modules.STOCK_LOCATION]: { stock_location_id: locations[1].id } },
      ])
    })

    describe("Seller Centre API (/seller/v1)", () => {
      it("lists only the signed-in seller's products", async () => {
        const a = await api.get("/seller/v1/products", sellerA)
        const b = await api.get("/seller/v1/products", sellerB)

        expect(a.data.products.map((p: { id: string }) => p.id)).toEqual([productA])
        expect(a.data.count).toBe(1)
        expect(b.data.products.map((p: { id: string }) => p.id)).toEqual([productB])
      })

      it("returns 404 for another seller's product", async () => {
        const own = await api.get(`/seller/v1/products/${productA}`, sellerA)
        expect(own.data.product.title).toBe("Kasavu saree")

        const other = await api.get(`/seller/v1/products/${productB}`, sellerA).catch(fail)
        expect(other.status).toBe(404)
      })

      it("lists only the seller's own stock locations", async () => {
        const { data } = await api.get("/seller/v1/stock-locations", sellerB)
        expect(data.stock_locations.map((l: { name: string }) => l.name)).toEqual(["Jaipur pickup"])
      })

      it("returns the seller user and seller from /me", async () => {
        const { data } = await api.get("/seller/v1/me", sellerA)
        expect(data.seller.handle).toBe("kochi-looms")
        expect(data.seller_user.email).toBe("a@kochilooms.test")
      })

      it("caps page size at 50", async () => {
        const res = await api.get("/seller/v1/products?limit=500", sellerA).catch(fail)
        expect(res.status).toBe(400)
      })

      it("refuses requests without a seller session", async () => {
        expect((await api.get("/seller/v1/products").catch(fail)).status).toBe(401)
        // An admin token is not a seller session.
        expect((await api.get("/seller/v1/products", admin).catch(fail)).status).toBe(401)
      })

      it("refuses disabled and not-yet-active seller users", async () => {
        expect((await api.get("/seller/v1/products", disabledUser).catch(fail)).status).toBe(403)
        expect((await api.get("/seller/v1/me", invitedUser).catch(fail)).status).toBe(403)
      })

      it("lets an unapproved seller open /me but not catalogue routes", async () => {
        const me = await api.get("/seller/v1/me", draftSeller)
        expect(me.data.seller.status).toBe("draft")
        expect((await api.get("/seller/v1/products", draftSeller).catch(fail)).status).toBe(403)
      })
    })

    describe("Every product belongs to a seller", () => {
      const body = {
        title: "Linen kurta",
        options: [{ title: "Size", values: ["M"] }],
        variants: [{ title: "M", options: { Size: "M" }, prices: [{ currency_code: "inr", amount: 1800 }] }],
      }

      it("rejects an admin product without a seller and saves nothing", async () => {
        const res = await api.post("/admin/products", body, admin).catch(fail)
        expect(res.status).toBe(400)

        const products = await getContainer().resolve(Modules.PRODUCT).listProducts({ title: "Linen kurta" })
        expect(products).toHaveLength(0)
      })

      it("links an admin product to the chosen seller", async () => {
        const { data: sellersList } = await api.get("/admin/v1/sellers", admin)
        const kochi = sellersList.sellers.find((s: { handle: string }) => s.handle === "kochi-looms")

        const res = await api.post(
          "/admin/products",
          { ...body, additional_data: { seller_id: kochi.id } },
          admin
        )
        expect(res.status).toBe(200)

        const own = await api.get("/seller/v1/products", sellerA)
        expect(own.data.products.map((p: { title: string }) => p.title)).toContain("Linen kurta")
        const other = await api.get("/seller/v1/products", sellerB)
        expect(other.data.products.map((p: { title: string }) => p.title)).not.toContain("Linen kurta")
      })
    })

    describe("Admin sellers (/admin/v1/sellers)", () => {
      it("creates a seller and invites a user", async () => {
        const created = await api.post(
          "/admin/v1/sellers",
          { handle: "mumbai-mills", display_name: "Mumbai Mills", state: "MH" },
          admin
        )
        expect(created.status).toBe(201)
        expect(created.data.seller.status).toBe("draft")

        const invited = await api.post(
          `/admin/v1/sellers/${created.data.seller.id}/users`,
          { email: "Owner@MumbaiMills.test" },
          admin
        )
        expect(invited.data.seller_user).toMatchObject({ email: "owner@mumbaimills.test", status: "invited" })

        const list = await api.get("/admin/v1/sellers?limit=10", admin)
        expect(list.data.count).toBe(4)

        const badId = await api.get("/admin/v1/sellers/not-an-id", admin).catch(fail)
        expect(badId.status).toBe(404)
      })

      it("rejects unknown fields and bad handles", async () => {
        const extra = await api
          .post("/admin/v1/sellers", { handle: "ok-handle", display_name: "X", status: "approved" }, admin)
          .catch(fail)
        expect(extra.status).toBe(400)

        const badHandle = await api
          .post("/admin/v1/sellers", { handle: "Bad Handle!", display_name: "X" }, admin)
          .catch(fail)
        expect(badHandle.status).toBe(400)
      })

      it("is admin-only", async () => {
        const res = await api
          .post("/admin/v1/sellers", { handle: "sneaky", display_name: "X" }, sellerA)
          .catch(fail)
        expect(res.status).toBe(401)
      })
    })
  },
})
