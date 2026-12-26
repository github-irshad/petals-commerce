import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { placeOrder, adminHeaders, setUpShop, shopper, type Who } from "../helpers/shop"
import { issueCreditNote } from "../../src/lib/invoicing/issue"
import { istDate } from "../../src/lib/invoicing/format"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { encrypt } from "../../src/lib/sensitive-data"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/seller/v1/reports/gstr1"

// A seller's GSTR-1 from their own issued invoices and credit notes (#124).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    it("reports only the seller's own documents, net of credit notes, and the HSN check holds", async () => {
      const container = getContainer()
      stubRazorpay()
      const shop = await setUpShop(container, [["kochi", "Mundu", 1500, { hs_code: "6211" }], ["blr", "Saree", 2000, { hs_code: "5208" }]])
      const sellers = container.resolve(SELLER_MODULE) as any
      await sellers.updateSellers([
        { id: shop.sellers.blr, legal_name: "Bangalore Looms", gstin_encrypted: encrypt("29AAACB1234C1Z1") },
        { id: shop.sellers.kochi, legal_name: "Kochi Craft", gstin_encrypted: encrypt("32AAACK1234C1Z2") },
      ])
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const signIn = async (email: string, seller: string): Promise<Who> => {
        const user = await sellers.createSellerUsers({ email, phone: "9847012345", seller_id: seller, status: "active", email_verified_at: new Date(), role: "owner" })
        const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
        return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
      }
      const kochi = await signIn("anu@kochi.test", shop.sellers.kochi)
      const blr = await signIn("ravi@blr.test", shop.sellers.blr)
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      const admin = await adminHeaders(container)
      const asha = await shopper(api, shop.store, codes)("9811111111")
      const { group } = await placeOrder(api, container, shop, ["Mundu", "Saree"], asha)
      const svc = container.resolve(INVOICING_MODULE) as any
      const invoices: Row[] = []
      for (const [n, a] of group.allocations.entries()) {
        await api.post(`/admin/v1/packages/${a.order_id}/shipment`, { courier_name: "Delhivery", awb: `DL765432${n}`, tracking_url: "https://track.example.com/1" }, admin)
        invoices.push((await api.post(`/admin/v1/packages/${a.order_id}/invoice`, {}, admin)).data.invoice)
      }
      const [own] = await svc.listInvoices({ seller_id: shop.sellers.kochi })
      const month = istDate(new Date()).slice(0, 7)
      const get = (q: string, who: Who = kochi) => api.get(`${url}${q}`, who).catch(fail)

      const before = (await get(`?month=${month}`)).data.report
      expect(before).toMatchObject({ month, totals: { invoices: 1, credit_notes: 0 }, missing_hsn: 0, rows: { b2b: 0, b2cl: 0, cdnr: 0, docs: 1, eco: 1, lines: own.content.lines.length } })
      expect(before.totals.taxable_value).toBeCloseTo(Number(own.taxable_value), 2)
      // Kochi to Bengaluru: IGST only.
      expect(before.totals.igst).toBeCloseTo(Number(own.tax_total), 2)
      expect(before.checks.map((c: Row) => c.ok)).toEqual([true, true])

      const lines = await get(`/file?month=${month}&table=lines`)
      expect(lines.headers["content-type"]).toMatch(/text\/csv/)
      expect(lines.headers["content-disposition"]).toBe(`attachment; filename="gstr1-${month}-lines.csv"`)
      expect(lines.data).toContain(own.number)
      expect(lines.data).toContain("6211")
      // Not the other seller's sale, nor the shopper's name.
      expect(lines.data).not.toContain("5208")
      expect(lines.data).not.toContain("Asha")
      const other = await get(`/file?month=${month}&table=lines`, blr)
      expect(other.data).toContain("5208")
      expect(other.data).not.toContain(own.number)

      // A whole credit nets the sale off table 7 and the HSN summary.
      await issueCreditNote(container, { invoice_id: own.id, reason: "Returned", source_id: "ret_gstr1" })
      const after = (await get(`?month=${month}`)).data.report
      expect(after.totals).toMatchObject({ taxable_value: 0, igst: 0, invoices: 1, credit_notes: 1 })
      expect(after.checks.map((c: Row) => c.ok)).toEqual([true, true])
      expect(after.rows.docs).toBe(2)

      // Other months are empty; bad input and visitors are refused.
      expect((await get("?month=2026-01")).data.report.rows).toMatchObject({ lines: 0, eco: 0 })
      expect((await get("?month=2099-01")).status).toBe(400)
      expect((await get("?month=2026-13")).status).toBe(400)
      expect((await get("")).status).toBe(400)
      expect((await get(`?month=${month}&seller_id=${shop.sellers.blr}`)).status).toBe(400)
      expect((await get(`/file?month=${month}&table=secrets`)).status).toBe(400)
      expect((await get(`?month=${month}`, asha)).status).toBe(401)
      expect((await get(`/file?month=${month}&table=lines`, { headers: {} })).status).toBe(401)
      jest.restoreAllMocks()
    })
  },
})
