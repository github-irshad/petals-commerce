import type { DocumentContent } from "../../invoicing/content"
import { feeDocument, feeSupplier, type FeeBuyer } from "../content"

const env = { PLATFORM_GSTIN: "32AAACS1234C1Z5", PLATFORM_LEGAL_NAME: "Petals Group", PLATFORM_ADDRESS: "1 Beach Road|Kochi 682001" } as unknown as NodeJS.ProcessEnv
const seller = (state: string): FeeBuyer => ({ id: "sel_1", name: "Kochi Craft LLP", trade_name: "Kochi Craft", address: ["1 Road"], state, gstin_encrypted: "enc" })
const n = { number: "SBMF/2627/00001", date: "2027-01-01", financial_year: "2627" }

describe("feeDocument (#123)", () => {
  it("adds up to the ledger to the paisa, with CGST and SGST in our own state and IGST elsewhere", () => {
    const sums = { commission: 232.5, fixed_fee: 20, gst: 45.45 }
    const near = feeDocument(feeSupplier(env)!, seller("KL"), sums, { month: "2026-12", idempotency_key: "k" })
    expect(near).toMatchObject({ type: "invoice", taxable_value: 252.5, tax_total: 45.45, total: 297.95, invoice_id: null })
    const c = near.content(n) as unknown as DocumentContent
    expect(c.totals.cgst + c.totals.sgst).toBeCloseTo(45.45, 2)
    expect(c.totals.igst).toBe(0)
    expect(c).toMatchObject({ number: n.number, supplier: { gstin: "32AAACS1234C1Z5", name: "Petals Group" }, buyer: { name: "Kochi Craft LLP", company: "Kochi Craft", gstin: null }, place_of_supply: "32-Kerala" })
    const far = feeDocument(feeSupplier(env)!, seller("KA"), sums, { month: "2026-12", idempotency_key: "k" }).content(n) as unknown as DocumentContent
    expect(far.totals).toMatchObject({ igst: 45.45, cgst: 0, sgst: 0 })
  })

  it("issues nothing without our GSTIN, name and address", () => {
    expect(feeSupplier({ ...env, PLATFORM_GSTIN: "" })).toBeNull()
    expect(feeSupplier({ ...env, PLATFORM_ADDRESS: " " })).toBeNull()
  })
})
