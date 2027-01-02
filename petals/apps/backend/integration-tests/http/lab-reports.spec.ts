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
import { getPrivateStorage } from "../../src/lib/private-storage"
import { declare } from "../helpers/declaration"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any>; headers: Record<string, string> }
const fail = (error: { response: Res }) => error.response

const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n")
const FIELDS = { lab_name: "Kerala Test House", nabl_certificate_no: "TC-5678", report_date: "2026-11-02", batch_no: "KF-1126" }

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

const form = (fields: Record<string, string>, file?: Buffer, type = "application/pdf") => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  if (file) fd.append("file", new Blob([new Uint8Array(file)], { type }), "report.pdf")
  return fd
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let seller: { headers: Record<string, string> }
    let other: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let store: { headers: Record<string, string> }
    let oil: string
    let saree: string

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      await sbmCatalogueLabReports({ container } as never)
      // The SBM storefront's key (the one on the brand's sales channel).
      const { data: keys } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "api_key",
        fields: ["token", "sales_channels.brand_config.id"],
        filters: { type: "publishable" },
      })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }

      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const auth = container.resolve(Modules.AUTH)
      const identity = async (email: string) => (await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })).id
      const [a, b] = await sellers.createSellers([
        { handle: "kerala-botanics", display_name: "Kerala Botanics", status: "approved" },
        { handle: "jaipur-leather", display_name: "Jaipur Leather", status: "approved" },
      ])
      await sellers.createSellerAddresses({ seller_id: a.id, type: "pickup", contact_name: "Anu", phone: "9847012345", address_1: "12 Spice Road", city: "Kochi", state: "KL", pincode: "682002" })
      const [ua, ub] = await sellers.createSellerUsers([
        { email: "a@botanics.test", seller_id: a.id, status: "active", email_verified_at: new Date() },
        { email: "b@jaipur.test", seller_id: b.id, status: "active", email_verified_at: new Date() },
      ])
      seller = tokenFor(container, SELLER_ACTOR, ua.id, await identity(ua.email))
      other = tokenFor(container, SELLER_ACTOR, ub.id, await identity(ub.email))
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      admin = tokenFor(container, "user", adminUser.id, await identity("mike@test.local"))

      const cats = await container.resolve(Modules.PRODUCT).listProductCategories({ handle: ["skin-care", "womens-ethnic-wear"] })
      const cat = (h: string) => cats.find((c) => c.handle === h)!.id
      const create = async (title: string, category: string) =>
        (
          await api.post(
            "/seller/v1/products",
            {
              title,
              category_id: cat(category),
              options: [{ title: "Size", values: ["30 ml"] }],
              variants: [{ title: "30 ml", options: { Size: "30 ml" }, price: 1450, quantity: 5 }],
            },
            seller
          )
        ).data.product.id as string
      oil = await create("Kumkumadi face oil", "skin-care")
      saree = await create("Kasavu saree", "womens-ethnic-wear")
      await declare(api, oil, admin)
      await declare(api, saree, admin)
      // Required details for their categories (#109).
      await api.post(`/admin/v1/products/${oil}/attributes`, { values: { skin_type: ["Dry"], key_ingredients: "Saffron" } }, admin)
      await api.post(`/admin/v1/products/${saree}/attributes`, { values: { fabric: "Cotton" } }, admin)
    })

    it("needs a lab report before a skin care product goes to review, then shows it on the product page", async () => {
      expect((await api.get(`/seller/v1/products/${oil}/lab-report`, seller)).data).toMatchObject({ required: true, report: null })
      expect((await api.get(`/seller/v1/products/${saree}/lab-report`, seller)).data.required).toBe(false)

      const early = await api.post(`/seller/v1/products/${oil}/submit`, {}, seller).catch(fail)
      expect(early.status).toBe(400)
      expect(early.data.message).toContain("lab test report")
      // Clothing doesn't need one.
      expect((await api.post(`/seller/v1/products/${saree}/submit`, {}, seller)).status).toBe(200)

      const saved = await api.post(`/seller/v1/products/${oil}/lab-report`, form(FIELDS, PDF), seller)
      expect(saved.data.report).toEqual({ ...FIELDS, results: [], file_size: PDF.length })
      expect(JSON.stringify(saved.data)).not.toContain("file_key")

      // Stored encrypted, never as the plain PDF.
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["product_lab_report.file_key"], filters: { id: oil } })
      const key = rows[0].product_lab_report!.file_key as string
      expect(key).toMatch(new RegExp(`^products/${oil}/lab-report/[0-9a-f-]{36}\\.pdf\\.enc$`))
      const raw = await getPrivateStorage().get(key)
      expect(raw.includes(Buffer.from("%PDF"))).toBe(false)

      await api.post(`/seller/v1/products/${oil}/submit`, {}, seller)
      // Locked while under review.
      expect((await api.post(`/seller/v1/products/${oil}/lab-report`, form({ ...FIELDS, batch_no: "X" }), seller).catch(fail)).status).toBe(400)
      await api.post(`/admin/v1/products/${oil}/listing/decision`, { action: "approve" }, admin)

      const page = await api.get(`/store/v1/products/${oil}/lab-report`, store)
      expect(page.data.lab_report).toEqual({ ...FIELDS, results: [], file_size: PDF.length })
      // The product page picks the beauty layout from the category and gets the lab block with it (#151).
      const curation = await api.get(`/store/v1/products/${oil}/curation`, store)
      expect(curation.data).toMatchObject({ layout: "beauty", lab_report: { batch_no: FIELDS.batch_no }, best_before: null })
      const file = await api.get(`/store/v1/products/${oil}/lab-report/file`, { ...store, responseType: "arraybuffer" })
      expect(file.headers["content-type"]).toContain("application/pdf")
      expect(file.headers["content-disposition"]).toMatch(/^inline/)
      expect(Buffer.from(file.data as unknown as ArrayBuffer).equals(PDF)).toBe(true)

      // Changing a live product's report sends it back to review, and the old PDF is removed.
      const changed = await api.post(`/seller/v1/products/${oil}/lab-report`, form({ ...FIELDS, batch_no: "KF-1201" }, PDF), seller)
      expect(changed.data.back_to_review).toBe(true)
      await expect(getPrivateStorage().get(key)).rejects.toThrow()
      expect((await api.get(`/store/v1/products/${oil}/lab-report`, store).catch(fail)).status).toBe(404)
    })

    it("keeps key test results with the report and refuses bad ones", async () => {
      const results = [
        { test: "Microbial count", result: "Within limits" },
        { test: "pH", result: "5.5" },
      ]
      const saved = await api.post(`/seller/v1/products/${oil}/lab-report`, form({ ...FIELDS, results: JSON.stringify(results) }, PDF), seller)
      expect(saved.data.report.results).toEqual(results)
      const post = (r: unknown) => api.post(`/seller/v1/products/${oil}/lab-report`, form({ ...FIELDS, results: typeof r === "string" ? r : JSON.stringify(r) }), seller).catch(fail)
      expect((await post("not json")).status).toBe(400)
      expect((await post([{ test: "pH" }])).status).toBe(400)
      expect((await post([{ test: "pH", result: "5", extra: 1 }])).status).toBe(400)
      expect((await post(Array.from({ length: 11 }, (_, i) => ({ test: `Test ${i}`, result: "ok" })))).status).toBe(400)
      // Details-only change keeps the PDF and clears the results when sent empty.
      expect((await post([])).data.report.results).toEqual([])
    })

    it("refuses bad reports, other sellers and non-PDF files", async () => {
      const post = (fd: FormData, who = seller) => api.post(`/seller/v1/products/${oil}/lab-report`, fd, who).catch(fail)
      expect((await post(form(FIELDS))).status).toBe(400) // first save needs the PDF
      expect((await post(form(FIELDS, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), "image/jpeg"))).status).toBe(400)
      expect((await post(form(FIELDS, Buffer.from("%PDF-1.4\n<< /JavaScript (app.alert(1)) >>\n%%EOF")))).status).toBe(400)
      expect((await post(form({ ...FIELDS, report_date: "2099-01-01" }, PDF))).status).toBe(400)
      expect((await post(form({ ...FIELDS, nabl_certificate_no: "<b>" }, PDF))).status).toBe(400)
      expect((await post(form({ ...FIELDS, extra: "x" }, PDF))).status).toBe(400)
      expect((await post(form(FIELDS, PDF), other)).status).toBe(404)
      expect((await api.get(`/seller/v1/products/${oil}/lab-report`, other).catch(fail)).status).toBe(404)

      // Admin can add it; the store hides it until the product is live.
      expect((await api.post(`/admin/v1/products/${oil}/lab-report`, form(FIELDS, PDF), admin)).status).toBe(200)
      const adminFile = await api.get(`/admin/v1/products/${oil}/lab-report/file`, admin)
      expect(adminFile.status).toBe(200)
      expect((await api.get(`/store/v1/products/${oil}/lab-report/file`, store).catch(fail)).status).toBe(404)
    })
  },
})
