import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import type { ExecArgs } from "@medusajs/framework/types"
import { createProductCategoriesWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import seedSbmDemo from "../../src/scripts/seed-sbm-demo"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { SBM } from "../../src/lib/sbm-channel"

jest.setTimeout(4 * 60 * 1000)

type Headers = { headers: Record<string, string> }
const fail = (error: { response: { status: number; data: { message: string } } }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let key: Headers
    let admin: Headers
    const product = async (handle: string) => {
      const { data } = await getContainer()
        .resolve(ContainerRegistrationKeys.QUERY)
        .graph({ entity: "product", fields: ["id"], filters: { handle: `sbm-demo-${handle}` } })
      return data[0].id as string
    }
    const category = async (handle: string) => {
      const [c] = await getContainer().resolve(Modules.PRODUCT).listProductCategories({ handle })
      return c.id
    }

    beforeEach(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      await regionIndiaGst({ container })
      await salesChannelSbm({ container })
      await sbmCatalogueStructure({ container })
      await sbmCatalogueStructure({ container }) // idempotent
      await seedSbmDemo({ container, args: [] } as unknown as ExecArgs)

      const { data: keys } = await query.graph({
        entity: "api_key",
        fields: ["token"],
        filters: { title: SBM.publishableKeyTitle },
      })
      key = { headers: { "x-publishable-api-key": keys[0].token } }

      const user = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: "admin@test.local" }],
      })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken(
            { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
            { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
          )}`,
        },
      }
    })

    it("seeds the demo catalogue with attributes, sellers and the SBM channel", async () => {
      const { data } = await api.get("/store/products?limit=50&fields=handle", key)
      const demo = data.products.filter((p: { handle: string }) => p.handle.startsWith("sbm-demo-"))
      expect(demo.length).toBe(14)

      const sets = await api.get("/admin/v1/attribute-sets", admin)
      expect(sets.data.attribute_sets.map((s: { handle: string }) => s.handle).sort()).toEqual(
        ["accessories", "apparel", "bags", "fabrics", "footwear", "hair-care", "skin-care"]
      )
    })

    it("shows a product's attributes on the store, in set order", async () => {
      const { data } = await api.get(`/store/v1/products/${await product("chanderi-saree-fabric")}/attributes`, key)
      expect(data.attributes.map((a: { code: string; value: unknown }) => [a.code, a.value])).toEqual([
        ["fabric", "Chanderi"],
        ["weave", "Handloom"],
        ["length_m", 5.5],
        ["width_cm", 112],
        ["blouse_piece", true],
      ])
    })

    it("hides attributes of products outside the key's channel", async () => {
      const res = await api.get("/store/v1/products/prod_DOESNOTEXIST/attributes", key).catch(fail)
      expect(res.status).toBe(404)
    })

    it("returns category filters, inherited by child categories", async () => {
      const mens = await api.get(`/store/v1/product-categories/${await category("mens-clothing")}/filters`, key)
      expect(mens.data.filters.map((f: { code: string }) => f.code)).toEqual(["size", "colour", "fabric", "fit"])

      // Who it suits comes first (EC-343).
      const bags = await api.get(`/store/v1/product-categories/${await category("bags")}/filters`, key)
      expect(bags.data.filters[0]).toMatchObject({ code: "suitable_for", label: "Suitable for", type: "multi_select", options: ["Women", "Men"] })

      // Fabrics has its own set even though its parent (Ethnic wear) uses Apparel.
      const fabrics = await api.get(`/store/v1/product-categories/${await category("fabrics")}/filters`, key)
      expect(fabrics.data.filters.map((f: { code: string }) => f.code)).toEqual(["colour", "fabric", "weave"])

      const { result } = await createProductCategoriesWorkflow(getContainer()).run({
        input: {
          product_categories: [
            { name: "Dresses", handle: "dresses", is_active: true, parent_category_id: await category("womens-clothing") },
          ],
        },
      })
      const dresses = await api.get(`/store/v1/product-categories/${result[0].id}/filters`, key)
      expect(dresses.data.filters.map((f: { code: string }) => f.code)).toContain("fabric")
    })

    describe("POST /admin/v1/products/:id/attributes", () => {
      it("validates values against the category's set and keeps old values on failure", async () => {
        const id = await product("handloom-cotton-kurta")
        const bad = [
          { values: { fabric: "Plastic" } }, // not an allowed option
          { values: { fit: "Slim" } }, // required fabric missing
          { values: { fabric: "Cotton", heel_height: 3 } }, // not in the set
          { values: { fabric: "Cotton" }, extra: true }, // envelope is strict
        ]
        for (const body of bad) {
          const res = await api.post(`/admin/v1/products/${id}/attributes`, body, admin).catch(fail)
          expect(res.status).toBe(400)
        }
        const { data } = await api.get(`/admin/v1/products/${id}/attributes`, admin)
        expect(data.attributes.find((a: { code: string }) => a.code === "fabric").value).toBe("Cotton")
        expect(data.attribute_set.handle).toBe("apparel")
      })

      it("replaces values when they are valid", async () => {
        const id = await product("handloom-cotton-kurta")
        const { data } = await api.post(
          `/admin/v1/products/${id}/attributes`,
          { values: { fabric: "Khadi", fit: "Slim" } },
          admin
        )
        expect(data.attributes.map((a: { code: string; value: unknown }) => [a.code, a.value])).toEqual([
          ["fabric", "Khadi"],
          ["fit", "Slim"],
        ])
      })

      it("needs the product to be in a category with a set", async () => {
        const container = getContainer()
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: await ensureDemoSeller(container) },
            products: [{ title: "Loose item", options: [{ title: "Size", values: ["One"] }], variants: [{ title: "One", options: { Size: "One" }, prices: [] }] }],
          },
        })
        const res = await api
          .post(`/admin/v1/products/${result[0].id}/attributes`, { values: { fabric: "Cotton" } }, admin)
          .catch(fail)
        expect(res.status).toBe(400)
      })
    })
  },
})
