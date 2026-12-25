import { documentNumber, financialYear, istDate, MAX_NUMBER_LENGTH, sellerPrefix } from "../format"
import { creditedBefore, creditLines, deliveryLine, docLine, splitTax, totalsOf } from "../content"
import { renderDocumentPdf } from "../pdf"
import { gstStateLabel } from "../../indian-ids"

describe("document numbers (#90)", () => {
  it("works out the Indian financial year in India time (April to March)", () => {
    expect(financialYear(new Date("2026-12-25T10:00:00Z"))).toBe("2627")
    expect(financialYear(new Date("2027-03-31T18:29:59Z"))).toBe("2627") // 23:59:59 IST on 31 March
    expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe("2728") // 00:00 IST on 1 April
    expect(financialYear(new Date("2026-03-31T12:00:00Z"))).toBe("2526")
    expect(financialYear(new Date("2099-06-01T00:00:00Z"))).toBe("9900")
    expect(istDate(new Date("2027-03-31T18:30:00Z"))).toBe("2027-04-01")
  })

  it("formats KL01/2627/00001 and credit notes in their own series, never over 16 characters", () => {
    expect(documentNumber("invoice", "KL01", "2627", 1)).toBe("KL01/2627/00001")
    expect(documentNumber("credit_note", "KL01", "2627", 1)).toBe("KL01C/2627/00001")
    expect(documentNumber("credit_note", "KL01", "2627", 99999)).toHaveLength(MAX_NUMBER_LENGTH)
    expect(documentNumber("invoice", "KL01", "2627", 123456)).toBe("KL01/2627/123456")
    expect(() => documentNumber("credit_note", "KL01", "2627", 100000)).toThrow(/16 characters/)
    expect(() => documentNumber("invoice", "KL01", "2627", 1234567)).toThrow(/16 characters/)
    expect(() => documentNumber("invoice", "KL01", "2627", 0)).toThrow()
    expect(() => documentNumber("invoice", "KL01", "2627", 1.5)).toThrow()
  })

  it("gives each seller a prefix from its state", () => {
    expect(sellerPrefix("KL", 1)).toBe("KL01")
    expect(sellerPrefix("in-ka", 99)).toBe("KA99")
    expect(sellerPrefix("KA", 100)).toBe("KAA0")
    expect(sellerPrefix("KA", 135)).toBe("KAAZ")
    expect(sellerPrefix("KA", 136)).toBe("KAB0")
    expect(() => sellerPrefix("", 1)).toThrow(/state/)
    expect(() => sellerPrefix("KA", 100 + 26 * 36)).toThrow(/No invoice prefixes/)
  })

  it("prints place of supply with the GST state code", () => {
    expect(gstStateLabel("KL")).toBe("32-Kerala")
    expect(gstStateLabel("in-ka")).toBe("29-Karnataka")
    expect(gstStateLabel("AP")).toBe("37-Andhra Pradesh")
  })
})

describe("invoice amounts", () => {
  it("shares a line's tax across CGST and SGST, or IGST, to the paisa", () => {
    expect(splitTax(10.01, [{ code: "CGST", rate: 2.5 }, { code: "SGST", rate: 2.5 }])).toEqual([
      { code: "CGST", rate: 2.5, amount: 5 },
      { code: "SGST", rate: 2.5, amount: 5.01 },
    ])
    expect(splitTax(95.24, [{ code: "IGST", rate: 5 }])).toEqual([{ code: "IGST", rate: 5, amount: 95.24 }])
    expect(splitTax(0, [{ code: "IGST", rate: 5 }])).toEqual([])
    expect(splitTax(5, [{ code: "VAT", rate: 5 }])).toEqual([])
  })

  it("takes taxable value as the line total less its tax, and adds up", () => {
    const saree = docLine("item", { title: "Saree", variant: "Free", hsn: "5208", quantity: 1, total: 2000, tax_total: 95.24, tax_lines: [{ code: "CGST", rate: 2.5 }, { code: "SGST", rate: 2.5 }] })
    expect(saree).toMatchObject({ description: "Saree · Free", hsn: "5208", taxable_value: 1904.76, total: 2000 })
    const delivery = deliveryLine({ total: 99, tax_total: 15.1, tax_lines: [{ code: "IGST", rate: 18 }] })!
    expect(delivery).toMatchObject({ kind: "delivery", description: "Delivery charge", hsn: "996812", taxable_value: 83.9 })
    expect(deliveryLine({ total: 0, tax_total: 0, tax_lines: [] })).toBeNull()
    expect(totalsOf([saree, delivery])).toEqual({ taxable_value: 1988.66, cgst: 47.62, sgst: 47.62, utgst: 0, igst: 15.1, tax_total: 110.34, total: 2099 })
  })

  it("credits whole or part lines, never more than invoiced", () => {
    const two = docLine("item", { title: "Mundu", quantity: 2, total: 3000, tax_total: 142.86, tax_lines: [{ code: "IGST", rate: 5 }] })
    const delivery = deliveryLine({ total: 99, tax_total: 15.1, tax_lines: [{ code: "IGST", rate: 18 }] })!
    expect(creditLines([two, delivery])).toHaveLength(2)
    const one = creditLines([two, delivery], [{ line: 0, quantity: 1 }])
    expect(one).toHaveLength(1)
    expect(one[0]).toMatchObject({ quantity: 1, taxable_value: 1428.57, total: 1500 })
    expect(() => creditLines([two], [{ line: 0, quantity: 3 }])).toThrow(/only 2 of 2 left/)
    // Odd paise: two halves add up exactly to the line (cumulative rounding).
    const odd = docLine("item", { title: "Mundu", quantity: 2, total: 3000, tax_total: 457.63, tax_lines: [{ code: "IGST", rate: 18 }] })
    const a = creditLines([odd], [{ line: 0, quantity: 1 }])[0]
    const b = creditLines([odd], [{ line: 0, quantity: 1 }], false, creditedBefore([{ lines: [a] }]))[0]
    expect(a.invoice_line).toBe(0)
    expect(Math.round((a.total + b.total) * 100)).toBe(300000)
    expect(Math.round((a.taxes[0].amount + b.taxes[0].amount) * 100)).toBe(45763)
    expect(() => creditLines([odd], [{ line: 0, quantity: 1 }], false, { 0: 2 })).toThrow(/only 0 of 2 left/)
  })

  it("renders a PDF with plain text only", async () => {
    const line = docLine("item", { title: "Saree <script>", quantity: 1, total: 2000, tax_total: 95.24, tax_lines: [{ code: "IGST", rate: 5 }] })
    const party = { name: "Asha K", company: null, gstin: null, address: ["2 Church St", "Bengaluru 560034"], state: "KA", state_label: "29-Karnataka" }
    const pdf = await renderDocumentPdf({
      version: 1,
      type: "invoice",
      title: "Tax Invoice",
      number: "KL01/2627/00001",
      date: "2026-12-25",
      financial_year: "2627",
      order_number: "SBM-1001",
      supplier: { ...party, name: "Kochi Craft LLP", trade_name: "kochi-craft", gstin: "32ABCDE1234F1Z5", gstin_encrypted: null, state: "KL", state_label: "32-Kerala" },
      buyer: party,
      ship_to: party,
      place_of_supply: "29-Karnataka",
      lines: [line],
      totals: totalsOf([line]),
      texts: { sold_via: "Sold by Kochi Craft LLP via Selected by Mike", reverse_charge: "No", footer: "f", signatory: "s", prices_note: "INR", original: "o" },
    })
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-")
    expect(line.description).toBe("Saree script")
  })
})
