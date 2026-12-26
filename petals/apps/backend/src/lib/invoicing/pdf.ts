import PDFDocument from "pdfkit"
import { decrypt } from "../sensitive-data"
import { clean, type DocumentContent, type Party } from "./content"

/*
 * The GST invoice / credit note as a PDF (#90), made on the server with
 * PDFKit (built-in Helvetica, no network, no HTML, so nothing a seller or
 * shopper typed can run as markup). Layout only: what it says comes from
 * the frozen document content (src/lib/invoicing/content.ts, format.ts).
 */

const money = (n: number) => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Helvetica has no rupee sign; amounts are labelled INR.
export const ascii = (v: unknown) => clean(v, 300).replace(/\u00b7/g, "-").replace(/[^\x20-\x7e]/g, "?")

const MARGIN = 40
const WIDTH = 595.28 - MARGIN * 2

function party(doc: PDFKit.PDFDocument, title: string, p: Party, x: number, y: number, w: number, gstin: string | null) {
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#555555").text(title.toUpperCase(), x, y, { width: w })
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#1A1714").text(ascii(p.name), { width: w })
  doc.font("Helvetica").fontSize(9)
  if (p.company) doc.text(ascii(p.company), { width: w })
  for (const l of p.address) doc.text(ascii(l), { width: w })
  doc.text(`State: ${ascii(p.state_label)}`, { width: w })
  if (gstin) doc.text(`GSTIN: ${ascii(gstin)}`, { width: w })
  return doc.y
}

/** Runs `draw` on a new A4 PDF and returns its bytes. */
export async function pdfBytes(info: PDFKit.DocumentInfo, draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: MARGIN, info })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b: Buffer) => chunks.push(b))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)
  })
  draw(doc)
  doc.end()
  return done
}

export async function renderDocumentPdf(c: DocumentContent): Promise<Buffer> {
  return pdfBytes({ Title: `${c.title} ${c.number}`, Author: ascii(c.supplier.name), Subject: c.texts.sold_via, CreationDate: new Date(`${c.date}T00:00:00Z`) }, (doc) => drawDocument(doc, c))
}

/** Draws the invoice or credit note from the top of the current page. */
export function drawDocument(doc: PDFKit.PDFDocument, c: DocumentContent) {
  doc.fillColor("#1A1714").font("Helvetica-Bold").fontSize(16).text(c.title, MARGIN, MARGIN)
  doc.font("Helvetica").fontSize(8).fillColor("#555555").text(c.texts.original)
  doc.fillColor("#1A1714").fontSize(9)
  const right = MARGIN + WIDTH / 2
  doc.font("Helvetica-Bold").text(`${c.type === "credit_note" ? "Credit note" : "Invoice"} no: ${ascii(c.number)}`, right, MARGIN, { width: WIDTH / 2, align: "right" })
  doc.font("Helvetica").text(`Date: ${ascii(c.date)}`, { width: WIDTH / 2, align: "right" })
  if (c.order_number) doc.text(`Order: ${ascii(c.order_number)}`, { width: WIDTH / 2, align: "right" })
  doc.text(`Place of supply: ${ascii(c.place_of_supply)}`, { width: WIDTH / 2, align: "right" })
  if (c.against) {
    doc.text(`Against invoice ${ascii(c.against.invoice_number)} of ${ascii(c.against.invoice_date)}`, { width: WIDTH / 2, align: "right" })
    doc.text(`Reason: ${ascii(c.against.reason)}`, { width: WIDTH / 2, align: "right" })
  }

  let y = Math.max(doc.y, MARGIN + 50) + 14
  const supplierGstin = c.supplier.gstin_encrypted ? decrypt(c.supplier.gstin_encrypted) : c.supplier.gstin
  const col = (WIDTH - 20) / 3
  const y1 = party(doc, "Sold by (supplier)", c.supplier, MARGIN, y, col, supplierGstin)
  const y2 = party(doc, "Bill to", c.buyer, MARGIN + col + 10, y, col, c.buyer.gstin)
  const y3 = c.ship_to ? party(doc, "Ship to", c.ship_to, MARGIN + (col + 10) * 2, y, col, null) : y
  y = Math.max(y1, y2, y3) + 16

  // Lines: # | Description | HSN/SAC | Qty | Taxable | Tax | Total
  const cols = [
    { k: "n", w: 18, a: "left" },
    { k: "d", w: 170, a: "left" },
    { k: "h", w: 52, a: "left" },
    { k: "q", w: 28, a: "right" },
    { k: "t", w: 72, a: "right" },
    { k: "x", w: 103, a: "right" },
    { k: "s", w: WIDTH - 18 - 170 - 52 - 28 - 72 - 103, a: "right" },
  ] as const
  const row = (cells: string[], bold = false) => {
    let x = MARGIN
    const top = y
    let bottom = y
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8.5)
    cells.forEach((cell, i) => {
      doc.text(cell, x, top, { width: cols[i].w - 4, align: cols[i].a })
      bottom = Math.max(bottom, doc.y)
      x += cols[i].w
    })
    y = bottom + 4
    if (y > 760) {
      doc.addPage()
      y = MARGIN
    }
  }
  row(["#", "Description", "HSN/SAC", "Qty", "Taxable (INR)", "GST (INR)", "Total (INR)"], true)
  doc.moveTo(MARGIN, y - 2).lineTo(MARGIN + WIDTH, y - 2).strokeColor("#CCCCCC").stroke()
  c.lines.forEach((l, i) =>
    row([
      String(i + 1),
      ascii(l.description),
      ascii(l.hsn ?? "-"),
      String(l.quantity),
      money(l.taxable_value),
      l.taxes.length ? l.taxes.map((t) => `${t.code} ${t.rate}%: ${money(t.amount)}`).join("\n") : "Nil",
      money(l.total),
    ])
  )
  doc.moveTo(MARGIN, y).lineTo(MARGIN + WIDTH, y).strokeColor("#CCCCCC").stroke()
  y += 8

  const t = c.totals
  const sums: [string, number][] = [["Taxable value", t.taxable_value]]
  if (t.cgst) sums.push(["CGST", t.cgst])
  if (t.sgst) sums.push(["SGST", t.sgst])
  if (t.utgst) sums.push(["UTGST", t.utgst])
  if (t.igst) sums.push(["IGST", t.igst])
  sums.push(["Total tax", t.tax_total], [c.type === "credit_note" ? "Total credited (INR)" : "Invoice total (INR)", t.total])
  for (const [label, v] of sums) {
    const bold = label.startsWith("Invoice total") || label.startsWith("Total credited")
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5)
    doc.text(label, MARGIN + WIDTH - 260, y, { width: 160, align: "right" })
    doc.text(money(v), MARGIN + WIDTH - 100, y, { width: 100, align: "right" })
    y = doc.y + 2
  }

  y += 14
  doc.font("Helvetica").fontSize(8.5).fillColor("#1A1714")
  for (const line of [c.texts.sold_via, c.texts.reverse_charge, c.texts.prices_note]) {
    doc.text(ascii(line), MARGIN, y, { width: WIDTH })
    y = doc.y + 2
  }
  y += 18
  doc.font("Helvetica-Bold").text(ascii(c.texts.signatory), MARGIN, y, { width: WIDTH, align: "right" })
  doc.font("Helvetica").fontSize(7.5).fillColor("#555555").text(ascii(c.texts.footer), MARGIN, doc.y + 6, { width: WIDTH, align: "right" })
}
