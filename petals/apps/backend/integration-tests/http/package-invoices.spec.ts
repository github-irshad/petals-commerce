import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { encrypt } from "../../src/lib/sensitive-data"
import { getPrivateStorage } from "../../src/lib/private-storage"
import { SELLER_MODULE } from "../../src/modules/seller"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import { issueCreditNote, issueMissingInvoices } from "../../src/lib/invoicing/issue"
import { financialYear } from "../../src/lib/invoicing/format"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const COURIER = { courier_name: "Delhivery", awb: "DL7654321", tracking_url: "https://track.example.com/DL7654321" }
const BUYER_GSTIN = "29ABCDE1234F1Z5"

// GST invoice per package in the seller's name, issued when it ships, frozen; credit notes (#90).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>
    let admin: Who
    const fy = financialYear(new Date())

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000, { hs_code: "5208" }], ["kochi", "Mundu", 1500, { hs_code: "6211" }]])
      const sellers = getContainer().resolve(SELLER_MODULE) as any
      await sellers.updateSellers([
        { id: shop.sellers.blr, legal_name: "Bangalore Looms Pvt Ltd", gstin_encrypted: encrypt("29AAACB1234C1Z1") },
        { id: shop.sellers.kochi, legal_name: "Kochi Craft LLP", gstin_encrypted: encrypt("32AAACK1234C1Z2") },
      ])
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(getContainer())
    })
    afterEach(() => jest.restoreAllMocks())

    const svc = () => getContainer().resolve(INVOICING_MODULE) as any
    const invoiceOf = async (orderId: string) => {
      for (let i = 0; i < 40; i++) {
        const [inv] = await svc().listInvoices({ order_id: orderId })
        if (inv?.file_key) return inv
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("no invoice")
    }
    const pdfOf = (url: string, who: Who) => api.get(url, { ...who, responseType: "arraybuffer" })
    const sellerOf = (group: { allocations: { order_id: string; seller_id: string | null }[] }, seller: string) => group.allocations.find((a) => a.seller_id === seller)!.order_id

    it("issues one invoice per package in the seller's name when it ships, with GST by the seller's state", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const blr = sellerOf(group, shop.sellers.blr)
      const kochi = sellerOf(group, shop.sellers.kochi)
      const url = (pkg: string) => `/store/v1/orders/${orderId}/packages/${pkg}/invoice`

      // Not shipped yet: no invoice.
      expect((await pdfOf(url(blr), asha).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages.every((p: Row) => p.invoice === null)).toBe(true)

      await api.post(`/admin/v1/packages/${blr}/shipment`, COURIER, admin)
      await api.post(`/admin/v1/packages/${kochi}/shipment`, { ...COURIER, awb: "DL7654322" }, admin)
      const a = await invoiceOf(blr)
      const k = await invoiceOf(kochi)
      expect(a.number).toBe(`KA01/${fy}/00001`)
      expect(k.number).toBe(`KL01/${fy}/00001`)
      expect(a.number.length).toBeLessThanOrEqual(16)

      // Bengaluru seller to a Bengaluru address: CGST + SGST; Kochi seller: IGST.
      const ca = a.content
      expect(ca).toMatchObject({ type: "invoice", title: "Tax Invoice", order_number: expect.stringMatching(/^SBM-\d+$/), place_of_supply: "29-Karnataka" })
      expect(ca.supplier).toMatchObject({ name: "Bangalore Looms Pvt Ltd", gstin: null, state_label: "29-Karnataka" })
      expect(ca.supplier.gstin_encrypted).toMatch(/^v1:/)
      expect(JSON.stringify(ca)).not.toContain("29AAACB1234C1Z1")
      expect(ca.texts.sold_via).toBe("Sold by Bangalore Looms Pvt Ltd via Selected by Mike")
      expect(ca.buyer).toMatchObject({ name: "Asha K", state: "KA" })
      const saree = ca.lines.find((l: Row) => l.kind === "item")
      expect(saree).toMatchObject({ hsn: "5208", quantity: 1, total: 2000 })
      expect(saree.taxes.map((t: Row) => t.code).sort()).toEqual(["CGST", "SGST"])
      expect(k.content.lines.find((l: Row) => l.kind === "item").taxes.map((t: Row) => t.code)).toEqual(["IGST"])
      expect(ca.lines.some((l: Row) => l.kind === "delivery" && l.hsn === "996812")).toBe(true)
      // The invoice adds up to the seller order Medusa priced.
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "total", "tax_total"], filters: { id: [blr, kochi] } })
      for (const inv of [a, k]) {
        const o = (rows as Row[]).find((r) => r.id === inv.order_id)!
        expect(Number(inv.total)).toBeCloseTo(Number(o.total), 2)
        expect(Number(inv.tax_total)).toBeCloseTo(Number(o.tax_total), 1)
        expect(Number(inv.taxable_value) + Number(inv.tax_total)).toBeCloseTo(Number(inv.total), 2)
      }

      // Stored encrypted in private storage; the shopper downloads the PDF, nobody else does.
      const raw = await getPrivateStorage().get(a.file_key)
      expect(raw.subarray(0, 5).toString()).not.toBe("%PDF-")
      const res = await pdfOf(url(blr), asha)
      expect(res.headers["content-type"]).toMatch(/application\/pdf/)
      expect(res.headers["content-disposition"]).toMatch(/attachment; filename="invoice-KA01-/)
      expect(Buffer.from(res.data).subarray(0, 5).toString()).toBe("%PDF-")
      expect((await pdfOf(url(blr), ravi).catch(fail)).status).toBe(404)
      expect((await pdfOf(url(blr), shop.store).catch(fail)).status).toBe(401)
      // A package of a different order, or the checkout record itself: 404.
      expect((await pdfOf(`/store/v1/orders/${orderId}/packages/${orderId}/invoice`, asha).catch(fail)).status).toBe(404)
      const other = await placeOrder(api, getContainer(), shop, ["Mundu"], ravi)
      expect((await pdfOf(`/store/v1/orders/${other.orderId}/packages/${blr}/invoice`, ravi).catch(fail)).status).toBe(404)

      // The order page shows each package's invoice.
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order
      expect(detail.packages.find((p: Row) => p.order_id === blr).invoice).toEqual({ number: a.number, date: a.invoice_date })

      // Admin sees and downloads it; issuing again returns the same invoice.
      const panel = (await api.get(`/admin/v1/packages/${blr}/invoice`, admin)).data
      expect(panel).toMatchObject({ invoice: { number: a.number, total: Number(a.total) }, credit_notes: [], can_issue: false })
      expect(Buffer.from((await pdfOf(`/admin/v1/packages/${blr}/invoice/file`, admin)).data).subarray(0, 5).toString()).toBe("%PDF-")
      expect((await api.post(`/admin/v1/packages/${blr}/invoice`, {}, admin)).data.invoice.number).toBe(a.number)
      expect(await svc().listInvoices({ order_id: blr })).toHaveLength(1)
      expect((await pdfOf(`/admin/v1/packages/${blr}/invoice/file`, asha).catch(fail)).status).toBe(401)
    })

    it("puts the buyer's GSTIN and billing name on the invoice, and keeps it frozen", async () => {
      const asha = await signUp("9833333333")
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, asha)
      const cartId = data.cart.id
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: shop.variants.Mundu, quantity: 2 }, asha)
      const address = { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "KA", postal_code: "560034", country_code: "in", phone: "9800000000" }
      await api.post(`/store/carts/${cartId}`, { shipping_address: address, billing_address: { ...address, first_name: "Asha", last_name: "Textiles", company: "Asha Textiles", metadata: { gstin: BUYER_GSTIN } } }, asha)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, asha)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, asha)
      await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, asha)
      const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, asha)
      expect(done.type).toBe("order")
      let pkg = ""
      for (let i = 0; i < 40 && !pkg; i++) {
        const { data: d } = await api.get(`/store/v1/orders/${done.order.id}`, asha).catch(fail)
        pkg = d?.order?.packages?.[0]?.order_id ?? ""
        if (!pkg) await new Promise((r) => setTimeout(r, 250))
      }
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      const inv = await invoiceOf(pkg)
      expect(inv.content.buyer).toMatchObject({ name: "Asha Textiles", company: "Asha Textiles", gstin: BUYER_GSTIN })
      expect(inv.content.ship_to).toMatchObject({ name: "Asha K" })
      expect(inv.content.lines[0]).toMatchObject({ quantity: 2, hsn: "6211" })

      // Frozen: no edit, no delete, the PDF key is saved once.
      await expect(svc().updateInvoices({ id: inv.id, content: { ...inv.content, buyer: { ...inv.content.buyer, name: "Someone else" } } })).rejects.toThrow(/frozen/)
      await expect(svc().updateInvoices({ id: inv.id, total: 1 })).rejects.toThrow(/frozen/)
      await expect(svc().updateInvoices({ id: inv.id, file_key: "invoices/x.pdf" })).rejects.toThrow(/frozen/)
      await expect(svc().deleteInvoices([inv.id])).rejects.toThrow(/frozen/)
      await expect(svc().softDeleteInvoices([inv.id])).rejects.toThrow(/frozen/)

      // Corrections are credit notes, in their own series, never more than invoiced.
      const one = await issueCreditNote(getContainer(), { invoice_id: inv.id, reason: "Returned one Mundu", source_id: "ret_test_1", lines: [{ line: 0, quantity: 1 }] })
      expect(one.number).toBe(`KL01C/${fy}/00001`)
      expect(one.content).toMatchObject({ type: "credit_note", title: "Credit Note", against: { invoice_number: inv.number, reason: "Returned one Mundu" } })
      expect(Number(one.total)).toBeCloseTo(inv.content.lines[0].total / 2, 1)
      // The same return credits once.
      expect((await issueCreditNote(getContainer(), { invoice_id: inv.id, reason: "again", source_id: "ret_test_1", lines: [{ line: 0, quantity: 1 }] })).id).toBe(one.id)
      await expect(issueCreditNote(getContainer(), { invoice_id: inv.id, reason: "x", lines: [{ line: 0, quantity: 5 }] })).rejects.toThrow(/only 1 of 2 left/)
      const two = await issueCreditNote(getContainer(), { invoice_id: inv.id, reason: "Second one", lines: [{ line: 0, quantity: 1 }], include_delivery: true })
      expect(two.number).toBe(`KL01C/${fy}/00002`)
      // Together they credit exactly the invoice, to the paisa; nothing is left.
      expect(Math.round((Number(one.total) + Number(two.total)) * 100)).toBe(Math.round(Number(inv.total) * 100))
      await expect(issueCreditNote(getContainer(), { invoice_id: inv.id, reason: "Everything" })).rejects.toThrow(/Nothing left/)
      await expect(svc().updateCreditNotes({ id: two.id, reason: "changed" })).rejects.toThrow(/frozen/)
      expect((await api.get(`/admin/v1/packages/${pkg}/invoice`, admin)).data.credit_notes.map((c: Row) => c.number)).toEqual([one.number, two.number])
    })

    it("numbers gap-free and once each under parallel issues; a failed issue uses no number", async () => {
      const seller = shop.sellers.kochi
      const issue = (n: number, fail = false) =>
        svc().issueDocument("invoice", {
          seller_id: seller,
          state: "KL",
          at: new Date(),
          build: (x: Row) => {
            if (fail) throw new Error("boom")
            return { seller_id: seller, order_id: `order_fake${n}`, number: x.number, financial_year: x.financial_year, sequence: x.sequence, invoice_date: x.date, issued_at: new Date(), place_of_supply: "32-Kerala", currency_code: "inr", taxable_value: 1, tax_total: 0, total: 1, content: {} }
          },
        })
      await expect(issue(0, true)).rejects.toThrow("boom")
      const made = await Promise.all(Array.from({ length: 12 }, (_, n) => issue(n + 1)))
      expect(made.map((m: Row) => m.sequence).sort((x: number, y: number) => x - y)).toEqual(Array.from({ length: 12 }, (_, n) => n + 1))
      expect(new Set(made.map((m: Row) => m.number)).size).toBe(12)
      // A second invoice for the same package is refused and its number given back.
      await expect(issue(1)).rejects.toThrow()
      expect((await issue(13)).sequence).toBe(13)
      // Another seller in the same state gets its own prefix and series.
      const other = await (getContainer().resolve(SELLER_MODULE) as any).createSellers({ handle: "kochi-two", display_name: "Kochi Two", status: "approved", state: "KL" })
      const first = await svc().issueDocument("invoice", { seller_id: other.id, state: "KL", at: new Date(), build: (x: Row) => ({ seller_id: other.id, order_id: "order_fakeother", number: x.number, financial_year: x.financial_year, sequence: x.sequence, invoice_date: x.date, issued_at: new Date(), place_of_supply: "32-Kerala", currency_code: "inr", taxable_value: 1, tax_total: 0, total: 1, content: {} }) })
      expect(first.number).toBe(`KL02/${fy}/00001`)
    })

    it("waits for the seller's GSTIN, then issues from admin or the safety-net job", async () => {
      await (getContainer().resolve(SELLER_MODULE) as any).updateSellers({ id: shop.sellers.blr, gstin_encrypted: null })
      const asha = await signUp("9844444444")
      const { group } = await placeOrder(api, getContainer(), shop, ["Saree", "Saree"].slice(0, 1), asha)
      const pkg = group.allocations[0].order_id
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      await new Promise((r) => setTimeout(r, 1500))
      expect(await svc().listInvoices({ order_id: pkg })).toHaveLength(0)
      expect((await api.get(`/admin/v1/packages/${pkg}/invoice`, admin)).data).toMatchObject({ invoice: null, can_issue: true })
      const refused = await api.post(`/admin/v1/packages/${pkg}/invoice`, {}, admin).catch(fail)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/GSTIN/)
      await (getContainer().resolve(SELLER_MODULE) as any).updateSellers({ id: shop.sellers.blr, gstin_encrypted: encrypt("29AAACB1234C1Z1") })
      expect(await issueMissingInvoices(getContainer(), new Date(Date.now() + 10 * 60_000))).toEqual({ issued: 1, failed: 0 })
      expect((await api.get(`/admin/v1/packages/${pkg}/invoice`, admin)).data.invoice.number).toBe(`KA01/${fy}/00001`)
      expect(await issueMissingInvoices(getContainer(), new Date(Date.now() + 10 * 60_000))).toEqual({ issued: 0, failed: 0 })
    })
  },
})
