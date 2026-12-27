import { randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { adminHeaders, sellerLogin, type Who } from "../helpers/shop"
import { issueFeeInvoices } from "../../src/lib/fee-invoices/issue"
import { encrypt } from "../../src/lib/sensitive-data"
import { PAYOUT_MODULE } from "../../src/modules/payout"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(3 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// Monthly GST invoices for our fees, and credit notes (#123).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const env = { ...process.env }
    let kochi: string
    let me: Who
    let other: Who
    let admin: Who
    const ledger = () => getContainer().resolve(PAYOUT_MODULE) as any
    const db = () => getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
    /** Fees of one order on the ledger, as if posted at that moment. */
    const post = async (seller_id: string, order_id: string, at: string, commission: number, fixed: number, gst: number) => {
      const rows = await ledger().createPayoutLedgerEntries([{ type: "commission", amount: commission }, { type: "fixed_fee", amount: fixed }, { type: "gst_on_fees", amount: gst }].filter((r) => r.amount).map((r) => ({ ...r, seller_id, order_id })))
      await db().raw("update payout_ledger_entry set created_at = ? where id = any(?)", [new Date(at), rows.map((r: Row) => r.id)])
    }

    beforeEach(async () => {
      Object.assign(process.env, { PLATFORM_GSTIN: "32AAACS1234C1Z5", PLATFORM_LEGAL_NAME: "Petals Group", PLATFORM_ADDRESS: "1 Beach Road|Kochi 682001" })
      const container = getContainer()
      const sellers = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, state: string) => (await sellers.createSellers({ handle, display_name: handle, status: "approved", city: "x", state, gstin_encrypted: encrypt("32AAACK1234C1Z2") })).id as string
      kochi = await mk("kochi-craft", "KL")
      const blr = await mk("blr-looms", "KA")
      me = await sellerLogin(container, kochi, "anu@kochi.test")
      other = await sellerLogin(container, blr, "ravi@blr.test")
      admin = await adminHeaders(container)
      await post(kochi, "order_1", "2026-12-10T06:00:00Z", -232.5, -20, -45.45)
      // 11:30 PM UTC on the 31st is January in India.
      await post(kochi, "order_2", "2026-12-31T23:30:00Z", -100, -20, -21.6)
      await post(blr, "order_3", "2026-12-20T06:00:00Z", -150, -20, -30.6)
    })
    afterEach(() => {
      process.env = { ...env }
    })

    it("issues one frozen invoice per seller and month, credits fees given back later, and shows each seller only their own", async () => {
      expect(await issueFeeInvoices(getContainer(), new Date("2026-12-31T12:00:00Z"))).toMatchObject({ issued: 0 })
      const jan = new Date("2027-01-01T22:00:00Z")
      expect(await issueFeeInvoices(getContainer(), jan)).toEqual({ issued: 2, failed: 0, waiting: false })
      expect(await issueFeeInvoices(getContainer(), jan)).toMatchObject({ issued: 0 })

      const mine = (await api.get("/seller/v1/fee-documents?month=2026-12", me)).data
      expect(mine).toMatchObject({ count: 1, documents: [{ type: "invoice", month: "2026-12", date: "2027-01-02", taxable_value: 252.5, tax_total: 45.45, total: 297.95 }] })
      const invoice = mine.documents[0]
      expect(invoice.number).toMatch(/^SBMF\/2627\/0000[12]$/)
      const pdf = await api.get(`/seller/v1/fee-documents/${invoice.id}/pdf`, { ...me, responseType: "arraybuffer" })
      expect(Buffer.from(pdf.data).subarray(0, 5).toString()).toBe("%PDF-")
      expect((await api.get(`/seller/v1/fee-documents/${invoice.id}/pdf`, other).catch(fail)).status).toBe(404)
      expect((await api.get(`/admin/v1/fee-documents`, me).catch(fail)).status).toBe(401)
      await expect(db().raw("update fee_document set total = 1 where id = ?", [invoice.id])).rejects.toThrow(/frozen/)
      await expect(db().raw("delete from fee_document where id = ?", [invoice.id])).rejects.toThrow(/frozen/)

      // In January order_1 comes back: its December fees are credited, January's own are invoiced.
      await post(kochi, "order_1", "2027-01-15T06:00:00Z", 232.5, 20, 45.45)
      expect(await issueFeeInvoices(getContainer(), new Date("2027-02-01T22:00:00Z"))).toMatchObject({ issued: 2, failed: 0 })
      const later = (await api.get("/seller/v1/fee-documents?month=2027-01", me)).data.documents as Row[]
      expect(later.find((d) => d.type === "invoice")).toMatchObject({ total: 141.6 })
      expect(later.find((d) => d.type === "credit_note")).toMatchObject({ total: 297.95, invoice_id: invoice.id, number: "SBMFC/2627/00001" })
    })

    it("waits for our GSTIN, then lets our team credit an invoice once and never past its amount", async () => {
      process.env.PLATFORM_GSTIN = ""
      const jan = new Date("2027-01-01T22:00:00Z")
      expect(await issueFeeInvoices(getContainer(), jan)).toMatchObject({ issued: 0, waiting: true })
      process.env.PLATFORM_GSTIN = "32AAACS1234C1Z5"
      await issueFeeInvoices(getContainer(), jan)
      const { documents } = (await api.get(`/admin/v1/fee-documents?seller_id=${kochi}`, admin)).data
      const credit = (body: Row, who = admin) => api.post(`/admin/v1/fee-documents/${documents[0].id}/credit`, body, who).catch(fail)
      const body = { amount: 100, reason: "Charged twice", idempotency_key: randomUUID() }
      expect((await credit(body, me)).status).toBe(401)
      const [a, b] = await Promise.all([credit(body), credit(body)])
      expect([a.data, b.data]).toMatchObject([{ credit_note: {} }, { credit_note: {} }])
      expect(a.data.credit_note.id).toBe(b.data.credit_note.id)
      expect((await credit({ ...body, amount: 152.51, idempotency_key: randomUUID() })).status).toBe(400)
      const back = (await ledger().listPayoutLedgerEntries({ seller_id: kochi, type: "adjustment" })) as Row[]
      expect(back.map((r) => Number(r.amount))).toEqual([118])
      expect(back[0].note).toBe(`Credit note ${a.data.credit_note.number}: Charged twice`)
      expect((await api.post(`/admin/v1/fee-documents/${a.data.credit_note.id}/credit`, { ...body, idempotency_key: randomUUID() }, admin).catch(fail)).status).toBe(400)
    })
  },
})
