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
import sbmCatalogueLabReports from "../../src/migration-scripts/sbm-catalogue-lab-reports"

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
    let skinCat: string
    let shirtCat: string

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      await sbmCatalogueLabReports({ container } as never)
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

    const HEADER =
      "product_ref,title,description,brand,hs_code,pick_note,Size,Colour,sku,price,mrp,stock,weight_g,length_cm,width_cm,height_cm,Fabric,Fit,Sleeve,Care,generic_name,manufacturer_name,manufacturer_address,country_of_origin,net_quantity,net_quantity_unit,care_name,care_phone,care_email,care_address,importer_name,importer_address,warranty"
    const line = (cells: Record<number, string>) => Array.from({ length: 32 }, (_, i) => cells[i] ?? "").join(",")
    const CSV = [
      HEADER,
      // K1: two sizes, brand, details and legal label
      line({ 0: "K1", 1: "Handloom kurta", 3: "Kochi Looms", 4: "6211", 6: "M", 8: "KL-K1-M", 9: "1450", 10: "1600", 11: "5", 12: "400", 13: "30", 14: "25", 15: "5", 16: "Cotton", 17: "Regular", 20: "Kurta", 21: "Kochi Looms", 22: "Kochi Kerala", 23: "IN", 24: "1", 25: "piece", 26: "Kochi Looms", 27: "9847012345", 28: "care@kochilooms.test", 29: "Kochi Kerala" }),
      line({ 0: "K1", 6: "L", 8: "KL-K1-L", 9: "1450", 10: "1600", 11: "3" }),
      // bad: price above MRP
      line({ 0: "BAD", 1: "Pricey shirt", 6: "M", 9: "2000", 10: "1500", 16: "Linen" }),
      // bad: fabric missing (required)
      line({ 0: "NOFAB", 1: "Plain tee", 6: "S", 9: "500", 10: "500" }),
    ].join("\n")

    it("gives a template per category, checks the file, lists bad rows and imports the good products as drafts", async () => {
      const tpl = await api.get(`/seller/v1/products/import/template?category_id=${shirtCat}`, seller)
      expect(tpl.headers["content-type"]).toContain("text/csv")
      expect(String(tpl.data).replace(/^\uFEFF/, "").trim()).toBe(HEADER)
      const cols = (await api.get(`/seller/v1/products/import/template?category_id=${skinCat}&format=json`, seller)).data
      expect(cols).toMatchObject({ tracks_batches: true, requires_lab_report: true })
      expect(cols.columns).not.toContain("Fabric")

      const dry = (await api.post("/seller/v1/products/import", { category_id: shirtCat, csv: CSV, dry_run: true }, seller)).data
      expect(dry.ready.map((p: { product_ref: string }) => p.product_ref)).toEqual(["K1"])
      expect(dry.errors).toEqual([
        expect.objectContaining({ row: 4, product_ref: "BAD", message: expect.stringContaining("above the MRP") }),
        expect.objectContaining({ row: 5, product_ref: "NOFAB", message: expect.stringContaining("Fabric") }),
      ])
      expect(dry.created).toEqual([])
      expect((await api.get("/seller/v1/products", seller)).data.products).toHaveLength(0)

      const run = (await api.post("/seller/v1/products/import", { category_id: shirtCat, csv: CSV }, seller)).data
      expect(run.errors).toHaveLength(2)
      expect(run.created).toEqual([expect.objectContaining({ product_ref: "K1", title: "Handloom kurta", rows: [2, 3] })])
      expect(run.created[0].note).toBeUndefined()
      const id = run.created[0].id

      const product = (await api.get(`/seller/v1/products/${id}`, seller)).data.product
      expect(product.variants.map((v: { title: string }) => v.title).sort()).toEqual(["L", "M"])
      const size = (t: string) => product.variants.find((v: { title: string }) => v.title === t)
      expect(size("M")).toMatchObject({ weight: 400, length: 30, width: 25, height: 5 })
      expect(size("L").weight).toBeNull()
      const attrs = (await api.get(`/seller/v1/products/${id}/attributes`, seller)).data.attributes
      expect(attrs.find((a: { code: string }) => a.code === "fabric").value).toBe("Cotton")
      const legal = (await api.get(`/seller/v1/products/${id}/declaration`, seller)).data
      expect(legal.declaration).toMatchObject({ generic_name: "Kurta", country_of_origin: "IN" })
      expect(Object.values(legal.declaration.mrp)).toEqual([1600, 1600])
      expect(legal.missing).toEqual([])
      const { data: linked } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["product_brand.name"], filters: { id } })
      expect((linked[0] as { product_brand?: { name: string } }).product_brand?.name).toBe("Kochi Looms")
      // Another seller can't see it.
      expect((await api.get(`/seller/v1/products/${id}`, other).catch(fail)).status).toBe(404)
    })

    it("refuses bad requests and files that don't match the template", async () => {
      const post = (body: object) => api.post("/seller/v1/products/import", body, seller).catch(fail)
      expect((await post({ category_id: "pcat_nope", csv: CSV })).status).toBe(400)
      expect((await post({ category_id: shirtCat, csv: CSV, extra: 1 })).status).toBe(400)
      const wrong = (await post({ category_id: skinCat, csv: CSV, dry_run: true })).data
      expect(wrong.errors[0].message).toContain("aren't in this category's template")
      expect((await api.post("/seller/v1/products/import", { category_id: shirtCat, csv: CSV }).catch(fail)).status).toBe(401)
      expect((await api.get(`/seller/v1/products/import/template?category_id=x`, seller).catch(fail)).status).toBe(400)
    })
  },
})
