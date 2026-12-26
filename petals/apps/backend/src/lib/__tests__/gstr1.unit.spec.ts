import type { DocLine, DocumentContent } from "../invoicing/content"
import { creditLines, docLine, totalsOf } from "../invoicing/content"
import { gstr1Counts, gstr1Csv } from "../gst-reports/files"
import { buildGstr1, type Gstr1Invoice, type Gstr1Note } from "../gst-reports/gstr1"
import { parseCsv } from "../product-import"

const OP = { gstin: "32AAAAA0000A1Z5", name: "Petals" }
const local = (rate: number) => (rate ? [{ code: "CGST", rate: rate / 2 }, { code: "SGST", rate: rate / 2 }] : [])
const inter = (rate: number) => (rate ? [{ code: "IGST", rate }] : [])
/** A line at a tax-inclusive total. */
const line = (total: number, rate: number, taxes: { code: string; rate: number }[], hsn: string | null = "5208", quantity = 1, kind: DocLine["kind"] = "item") =>
  docLine(kind, { title: "Saree", hsn, quantity, total, tax_total: Math.round((total * rate * 100) / (100 + rate)) / 100, tax_lines: taxes })

function invoice(n: number, lines: DocLine[], opts: { gstin?: string; place?: string; name?: string } = {}): Gstr1Invoice {
  const totals = totalsOf(lines)
  const content = {
    supplier: { state_label: "32-Kerala" },
    buyer: { name: opts.name ?? "Asha K", company: opts.gstin ? opts.name ?? "Asha Textiles" : null, gstin: opts.gstin ?? null },
    place_of_supply: opts.place ?? "32-Kerala",
    order_number: `SBM-${1000 + n}`,
    lines,
    totals,
  } as unknown as DocumentContent
  return { id: `inv_${n}`, number: `KL01/2627/0000${n}`, date: "2026-12-05", sequence: n, total: totals.total, content }
}
function note(n: number, of: Gstr1Invoice, pick?: { line: number; quantity: number }[]): Gstr1Note {
  const lines = creditLines(of.content.lines, pick)
  const content = { ...of.content, lines, totals: totalsOf(lines), against: { invoice_number: of.number, invoice_date: of.date, reason: "Return" } }
  return { id: `crn_${n}`, number: `KL01C/2627/0000${n}`, date: "2026-12-20", sequence: n, total: content.totals.total, content, invoice_total: of.total }
}
const rows = (csv: string) => parseCsv(csv).filter((r) => r.some(Boolean))

describe("GSTR-1 for a seller's month (#124)", () => {
  const b2b = invoice(1, [line(2100, 5, local(5)), line(1180, 18, local(18), "3304", 2), line(59, 18, local(18), "996812", 1, "delivery")], { gstin: "32ABCDE1234F1Z5" })
  const b2csLocal = invoice(2, [line(1050, 5, local(5)), line(59, 18, local(18), "996812", 1, "delivery")])
  const b2csInter = invoice(3, [line(999.99, 5, inter(5), "6211", 3)], { place: "29-Karnataka" })
  const b2cl = invoice(4, [line(118_000.01, 18, inter(18), "4202")], { place: "29-Karnataka" })
  const nil = invoice(5, [line(500, 0, [], "5208")])
  const all = [b2b, b2csLocal, b2csInter, b2cl, nil]

  it("puts each invoice in its table, per rate", () => {
    const r = buildGstr1("2026-12", all, [])
    expect(r.b2b.map((x) => [x.number, x.rate, x.value])).toEqual([["KL01/2627/00001", 5, 3339], ["KL01/2627/00001", 18, 3339]])
    expect(r.b2b[0]).toMatchObject({ gstin: "32ABCDE1234F1Z5", name: "Asha Textiles", taxable_value: 2000, cgst: 50, sgst: 50, igst: 0 })
    expect(r.b2cl).toHaveLength(1)
    expect(r.b2cl[0]).toMatchObject({ number: "KL01/2627/00004", place_of_supply: "29-Karnataka", rate: 18, cgst: 0, sgst: 0 })
    expect(r.b2cs.map((x) => [x.place_of_supply, x.rate])).toEqual([["29-Karnataka", 5], ["32-Kerala", 5], ["32-Kerala", 18]])
    expect(r.nil).toEqual([{ supply: "intra", registered: false, value: 500 }])
    expect(r.docs).toEqual([{ nature: "Invoices for outward supply", from: "KL01/2627/00001", to: "KL01/2627/00005", total: 5, cancelled: 0 }])
    // Services carry no quantity.
    expect(r.hsn_b2b.find((h) => h.hsn === "996812")).toMatchObject({ quantity: 0, uqc: "NA" })
    expect(r.hsn_b2b.find((h) => h.hsn === "3304")).toMatchObject({ quantity: 2, value: 1180, taxable_value: 1000 })
  })

  it("keeps an inter-state invoice of exactly ₹1 lakh, and any local one, in table 7", () => {
    const r = buildGstr1("2026-12", [invoice(1, [line(100_000, 18, inter(18))], { place: "29-Karnataka" }), invoice(2, [line(150_000, 18, local(18))])], [])
    expect(r.b2cl).toEqual([])
    expect(r.b2cs).toHaveLength(2)
  })

  it("credits: 9B for GSTIN buyers and table 5 invoices, netted off table 7 otherwise", () => {
    const r = buildGstr1("2026-12", all, [note(1, b2b, [{ line: 1, quantity: 1 }]), note(2, b2csLocal), note(3, b2cl)])
    expect(r.cdnr).toHaveLength(1)
    expect(r.cdnr[0]).toMatchObject({ number: "KL01C/2627/00001", rate: 18, taxable_value: 500, cgst: 45, sgst: 45, value: 590 })
    expect(r.cdnur.map((x) => x.number)).toEqual(["KL01C/2627/00003"])
    // Wholly credited: nothing left in Kerala.
    expect(r.b2cs.filter((x) => x.place_of_supply === "32-Kerala").map((x) => [x.taxable_value, x.cgst, x.sgst])).toEqual([[0, 0, 0], [0, 0, 0]])
    expect(r.hsn_b2b.find((h) => h.hsn === "3304")).toMatchObject({ quantity: 1, taxable_value: 500 })
    expect(r.docs[1]).toMatchObject({ nature: "Credit Note", from: "KL01C/2627/00001", to: "KL01C/2627/00003", total: 3 })
    expect(r.checks.every((c) => c.ok)).toBe(true)
  })

  it("a credit note for last month's invoice still uses that invoice's size, and can make a month negative", () => {
    const r = buildGstr1("2027-01", [], [note(1, b2cl), note(2, b2csInter)])
    expect(r.cdnur).toHaveLength(1)
    expect(r.b2cs[0].taxable_value).toBeLessThan(0)
    expect(r.checks.every((c) => c.ok)).toBe(true)
    // A negative number is a number in the file, not text.
    expect(rows(gstr1Csv(r, "b2cs", OP))[1][4]).toBe(String(r.b2cs[0].taxable_value))
  })

  it("HSN totals equal the B2B and B2C tables to the paisa, over many odd amounts and credits", () => {
    const rates = [0, 5, 12, 18]
    let seed = 7
    const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
    const docs = Array.from({ length: 300 }, (_, n) => {
      const away = next(2) === 1
      const lines = Array.from({ length: 1 + next(4) }, () => {
        const rate = rates[next(4)]
        return line((100 + next(9_000_000)) / 100, rate, away ? inter(rate) : local(rate), ["5208", "6211", "3304"][next(3)], 1 + next(3))
      })
      return invoice(n + 1, lines, { place: away ? "29-Karnataka" : undefined, gstin: next(3) === 0 ? "29ABCDE1234F1Z5" : undefined })
    })
    const notes = docs.filter((_, n) => n % 4 === 0).map((d, n) => note(n + 1, d, [{ line: 0, quantity: 1 }]))
    const r = buildGstr1("2026-12", docs, notes)
    expect(r.checks).toHaveLength(2)
    for (const c of r.checks) {
      expect(c.hsn).toEqual(c.tables)
      expect(c.ok).toBe(true)
      expect(c.hsn.taxable_value).toBeGreaterThan(0)
    }
  })

  it("counts lines sold without an HSN code", () => {
    const r = buildGstr1("2026-12", [invoice(1, [line(105, 5, local(5), null)])], [])
    expect(r.missing_hsn).toBe(1)
    expect(r.checks.every((c) => c.ok)).toBe(true)
  })

  it("writes portal column names, safe text and no shopper names", () => {
    const evil = invoice(6, [line(1050, 5, local(5))], { gstin: "32ABCDE1234F1Z5", name: '=HYPERLINK("http://x"), Ltd' })
    const r = buildGstr1("2026-12", [...all, evil], [])
    const file = rows(gstr1Csv(r, "b2b", OP))
    expect(file[0].slice(0, 5)).toEqual(["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value"])
    expect(file[1]).toEqual(["32ABCDE1234F1Z5", "Asha Textiles", "KL01/2627/00001", "05-Dec-2026", "3339", "32-Kerala", "N", "", "Regular B2B", OP.gstin, "5", "2000", "0"])
    expect(file.at(-1)![1]).toBe('\'=HYPERLINK("http://x"), Ltd')
    expect(gstr1Csv(r, "lines", OP)).not.toContain("Asha K")
    expect(rows(gstr1Csv(r, "eco", OP))[1].slice(0, 3)).toEqual(["Liable to collect tax u/s 52(TCS)", OP.gstin, "Petals"])
    expect(gstr1Counts(r)).toMatchObject({ b2b: 3, b2cl: 1, b2cs: 3, exemp: 1, cdnr: 0, docs: 1, eco: 1 })
    expect(gstr1Counts(buildGstr1("2026-11", [], []))).toMatchObject({ lines: 0, docs: 0, eco: 0 })
  })
})
