import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { loadPackage } from "../../../../../../lib/order-care/package"
import { packageDocuments, type CreditNoteRow, type InvoiceRow } from "../../../../../../lib/invoicing/issue"
import { issuePackageInvoiceWorkflow } from "../../../../../../workflows/issue-package-invoice"

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

const invoiceView = (i: InvoiceRow | null) =>
  i ? { id: i.id, number: i.number, invoice_date: i.invoice_date, issued_at: i.issued_at, taxable_value: Number(i.taxable_value), tax_total: Number(i.tax_total), total: Number(i.total), place_of_supply: i.content.place_of_supply, buyer_gstin: i.content.buyer.gstin } : null
const noteView = (c: CreditNoteRow) => ({ id: c.id, number: c.number, note_date: c.note_date, reason: c.reason, total: Number(c.total) })

async function view(req: AuthenticatedMedusaRequest) {
  const pkg = ORDER_ID.test(req.params.id) ? await loadPackage(req.scope, req.params.id) : null
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  const { invoice, credit_notes } = await packageDocuments(req.scope, pkg.order_id)
  return { invoice: invoiceView(invoice), credit_notes: credit_notes.map(noteView), can_issue: !invoice && !!pkg.shipped_at && pkg.status !== "cancelled" }
}

/** GET /admin/v1/packages/:id/invoice (#90): the package's GST invoice and credit notes. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await view(req))
}

/**
 * POST /admin/v1/packages/:id/invoice (#90): issue the invoice now, if it
 * wasn't issued when the package shipped (e.g. the seller's GSTIN was
 * missing then). Once issued it never changes; a second call returns it.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!ORDER_ID.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  await issuePackageInvoiceWorkflow(req.scope).run({ input: { order_id: req.params.id } })
  res.json(await view(req))
}
