import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { INVOICING_MODULE } from "../../modules/invoicing"
import type InvoicingModuleService from "../../modules/invoicing/service"
import type { DocumentContent } from "../invoicing/content"
import { istDate } from "../invoicing/format"
import { buildGstr1, type Gstr1, type Gstr1Invoice, type Gstr1Note } from "./gstr1"

type Row = { id: string; number: string; sequence: number; total: unknown; content: DocumentContent; invoice_date?: string; note_date?: string; invoice_id?: string }
const PAGE = 500

async function all(list: (skip: number) => Promise<unknown[]>): Promise<Row[]> {
  const rows: Row[] = []
  for (;;) {
    const page = (await list(rows.length)) as Row[]
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

/** One seller's GSTR-1 for a month ("2026-12", India time), from the documents issued in it. */
export async function sellerGstr1(container: MedusaContainer, sellerId: string, month: string, now = new Date()): Promise<Gstr1> {
  if (month > istDate(now).slice(0, 7)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose this month or an earlier one.")
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  // Dates are kept as yyyy-mm-dd text, so text order is date order.
  const within = { $gte: `${month}-01`, $lte: `${month}-31` }
  const [invoices, notes] = await Promise.all([
    all((skip) => svc.listInvoices({ seller_id: sellerId, invoice_date: within }, { select: ["id", "number", "sequence", "invoice_date", "total", "content"], order: { issued_at: "ASC", id: "ASC" }, take: PAGE, skip })),
    all((skip) => svc.listCreditNotes({ seller_id: sellerId, note_date: within }, { select: ["id", "number", "sequence", "note_date", "total", "content", "invoice_id"], order: { issued_at: "ASC", id: "ASC" }, take: PAGE, skip })),
  ])
  // Totals of the invoices the notes correct, which can be from an earlier month.
  const totals = new Map(invoices.map((i) => [i.id, Number(i.total)]))
  const missing = Array.from(new Set(notes.map((n) => n.invoice_id!))).filter((id) => !totals.has(id))
  for (let i = 0; i < missing.length; i += PAGE) {
    const ids = missing.slice(i, i + PAGE)
    for (const o of await svc.listInvoices({ id: ids, seller_id: sellerId }, { select: ["id", "total"], take: ids.length })) totals.set(o.id, Number(o.total))
  }
  const doc = (r: Row): Gstr1Invoice => ({ id: r.id, number: r.number, date: (r.invoice_date ?? r.note_date)!, sequence: r.sequence, total: Number(r.total), content: r.content })
  return buildGstr1(month, invoices.map(doc), notes.map((n): Gstr1Note => ({ ...doc(n), invoice_total: totals.get(n.invoice_id!) ?? 0 })))
}
