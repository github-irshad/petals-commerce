import { safeCell } from "../csv"
import type { Gstr1, HsnRow } from "./gstr1"

/*
 * GSTR-1 downloads (#124): one CSV per table. Column names follow the GST
 * portal's Returns Offline Tool, so an accountant can import them there.
 */

export const GSTR1_FILES = ["lines", "b2b", "b2cl", "b2cs", "exemp", "cdnr", "cdnur", "hsn_b2b", "hsn_b2c", "docs", "eco"] as const
export type Gstr1File = (typeof GSTR1_FILES)[number]

/** Our own GSTIN and name as the e-commerce operator. Empty until the business is registered (#3). */
export type Operator = { gstin: string; name: string }
export const operator = (): Operator => ({ gstin: (process.env.PLATFORM_GSTIN ?? "").trim().toUpperCase(), name: (process.env.PLATFORM_LEGAL_NAME ?? "").trim() })

type Cell = string | number
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** 2026-12-05 → 05-Dec-2026, the offline tool's date format. */
const day = (d: string) => `${d.slice(8, 10)}-${MONTHS[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`

// Numbers are ours and written as they are (a credit is negative); text can come from a buyer, so it can't be a formula.
const cell = (v: Cell) => (typeof v === "number" ? String(v) : safeCell(v))
/** With a byte-order mark, so Excel reads UTF-8. */
const csv = (rows: Cell[][]) => "\uFEFF" + rows.map((r) => r.map(cell).join(",") + "\r\n").join("")

const HSN_HEAD = ["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"]
const hsnRows = (rows: HsnRow[]): Cell[][] => [HSN_HEAD, ...rows.map((r) => [r.hsn, "", r.uqc, r.quantity, r.value, r.rate, r.taxable_value, r.igst, r.cgst, r.sgst, 0])]

const NIL_LABEL = (inter: boolean, registered: boolean) => `${inter ? "Inter" : "Intra"}-State supplies to ${registered ? "" : "un"}registered persons`

export function gstr1Csv(r: Gstr1, file: Gstr1File, op: Operator): string {
  switch (file) {
    case "lines":
      return csv([
        ["Document", "Number", "Date", "Against invoice", "Order", "Buyer GSTIN", "Buyer name", "Place Of Supply", "Item", "HSN", "Quantity", "Rate", "Taxable Value", "Integrated Tax", "Central Tax", "State/UT Tax", "Total"],
        ...r.lines.map((l) => [l.type, l.number, day(l.date), l.against, l.order_number, l.buyer_gstin, l.buyer_name, l.place_of_supply, l.description, l.hsn, l.quantity, l.rate, l.taxable_value, l.igst, l.cgst, l.sgst, l.total]),
      ])
    case "b2b":
      return csv([
        ["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"],
        ...r.b2b.map((x) => [x.gstin, x.name, x.number, day(x.date), x.value, x.place_of_supply, "N", "", "Regular B2B", op.gstin, x.rate, x.taxable_value, 0]),
      ])
    case "b2cl":
      return csv([
        ["Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
        ...r.b2cl.map((x) => [x.number, day(x.date), x.value, x.place_of_supply, "", x.rate, x.taxable_value, 0, op.gstin]),
      ])
    case "b2cs":
      return csv([
        ["Type", "Place Of Supply", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount", "E-Commerce GSTIN"],
        ...r.b2cs.map((x) => ["OE", x.place_of_supply, "", x.rate, x.taxable_value, 0, op.gstin]),
      ])
    case "exemp":
      return csv([
        ["Description", "Nil Rated Supplies", "Exempted(other than nil rated/non GST supply)", "Non-GST Supplies"],
        ...r.nil.map((x) => [NIL_LABEL(x.supply === "inter", x.registered), x.value, 0, 0]),
      ])
    case "cdnr":
      return csv([
        ["GSTIN/UIN of Recipient", "Receiver Name", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Reverse Charge", "Note Supply Type", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"],
        ...r.cdnr.map((x) => [x.gstin, x.name, x.number, day(x.date), "C", x.place_of_supply, "N", "Regular B2B", x.value, "", x.rate, x.taxable_value, 0]),
      ])
    case "cdnur":
      return csv([
        ["UR Type", "Note Number", "Note Date", "Note Type", "Place Of Supply", "Note Value", "Applicable % of Tax Rate", "Rate", "Taxable Value", "Cess Amount"],
        ...r.cdnur.map((x) => ["B2CL", x.number, day(x.date), "C", x.place_of_supply, x.value, "", x.rate, x.taxable_value, 0]),
      ])
    case "hsn_b2b":
      return csv(hsnRows(r.hsn_b2b))
    case "hsn_b2c":
      return csv(hsnRows(r.hsn_b2c))
    case "docs":
      return csv([["Nature of Document", "Sr. No. From", "Sr. No. To", "Total Number", "Cancelled"], ...r.docs.map((d) => [d.nature, d.from, d.to, d.total, d.cancelled])])
    case "eco":
      return csv([
        ["Nature of Supply", "GSTIN of E-Commerce Operator", "E-Commerce Operator Name", "Net value of supplies", "Integrated tax", "Central tax", "State/UT tax", "Cess"],
        ...(r.lines.length ? [["Liable to collect tax u/s 52(TCS)", op.gstin, op.name, r.eco.taxable_value, r.eco.igst, r.eco.cgst, r.eco.sgst, 0]] : []),
      ])
  }
}

/** Rows in each file, so the page can say what is empty. */
export const gstr1Counts = (r: Gstr1): Record<Gstr1File, number> => ({
  lines: r.lines.length,
  b2b: r.b2b.length,
  b2cl: r.b2cl.length,
  b2cs: r.b2cs.length,
  exemp: r.nil.length,
  cdnr: r.cdnr.length,
  cdnur: r.cdnur.length,
  hsn_b2b: r.hsn_b2b.length,
  hsn_b2c: r.hsn_b2c.length,
  docs: r.docs.length,
  eco: r.lines.length ? 1 : 0,
})
