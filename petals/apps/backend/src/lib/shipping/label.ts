import { ascii } from "../invoicing/pdf"

/*
 * The parcel label page (#115): who it goes to with a large PIN code, who
 * sent it, prepaid or the cash to collect, the box and what's inside. It
 * names the booked courier; the courier's own barcode label comes later (#118).
 */

export type LabelContent = {
  number: string
  to: { name: string; company: string | null; address_1: string | null; address_2: string | null; city: string | null; state: string | null; postal_code: string | null; phone: string | null }
  from: { name: string; lines: string[] }
  /** Cash to collect, or null when prepaid. */
  collect: number | null
  /** The booked courier and its tracking number (EC-309). */
  courier?: { name: string; awb: string } | null
  box: { weight: number; length: number; width: number; height: number } | null
  items: { title: string; sku: string | null; quantity: number }[]
}

/** Accents dropped ("José" → "Jose") so the built-in PDF font can print it. */
const latin = (v: string) => v.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, "-")
/** Whether the label can print this text (Latin letters only). */
export const printable = (v: string) => /^[\x20-\x7e\s\u00b7]*$/.test(latin(v))
const t = (v: unknown) => ascii(latin(String(v ?? "")))

const MARGIN = 40
const WIDTH = 595.28 - MARGIN * 2
const MAX_ITEMS = 12

export function drawLabel(doc: PDFKit.PDFDocument, l: LabelContent) {
  const rule = () => {
    doc.moveDown(0.6)
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + WIDTH, doc.y).lineWidth(0.7).strokeColor("#1A1714").stroke()
    doc.moveDown(0.6)
  }
  const line = (s: string, size = 11, font = "Helvetica") => doc.font(font).fontSize(size).text(s, MARGIN, doc.y, { width: WIDTH })
  doc.fillColor("#1A1714")
  doc.y = MARGIN
  line(`Order ${t(l.number)}`, 16, "Helvetica-Bold")
  line(l.collect === null ? "PREPAID - collect nothing" : `CASH ON DELIVERY - collect INR ${l.collect.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 13, "Helvetica-Bold")
  if (l.courier) line(`${t(l.courier.name)} - AWB ${t(l.courier.awb)}`, 13, "Helvetica-Bold")
  rule()
  line("DELIVER TO", 8)
  line(t(l.to.name), 17, "Helvetica-Bold")
  for (const part of [l.to.company, l.to.address_1, l.to.address_2, [l.to.city, l.to.state].filter(Boolean).join(", ")]) if (part) line(t(part), 13)
  if (l.to.postal_code) line(`PIN ${t(l.to.postal_code)}`, 26, "Helvetica-Bold")
  if (l.to.phone) line(`Phone ${t(l.to.phone)}`, 13)
  rule()
  line("FROM (return here if undelivered)", 8)
  line(t(l.from.name), 11, "Helvetica-Bold")
  for (const part of l.from.lines) line(t(part), 10)
  rule()
  if (l.box) line(`Box ${l.box.length} x ${l.box.width} x ${l.box.height} cm, ${l.box.weight} g`, 10)
  for (const i of l.items.slice(0, MAX_ITEMS)) line(`${i.quantity} x ${t(i.title)}${i.sku ? ` (${t(i.sku)})` : ""}`, 10)
  if (l.items.length > MAX_ITEMS) line(`and ${l.items.length - MAX_ITEMS} more, see the invoice`, 10)
}
