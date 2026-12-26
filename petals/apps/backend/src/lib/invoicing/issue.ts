import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { INVOICING_MODULE } from "../../modules/invoicing"
import type InvoicingModuleService from "../../modules/invoicing/service"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { gstStateLabel } from "../indian-ids"
import { groupNumber } from "../order-group/number"
import { getPrivateStorage } from "../private-storage"
import { decryptFile, encryptFile } from "../sensitive-data"
import { clean, creditedBefore, creditLines, deliveryLine, docLine, textsFor, totalsOf, type DocLine, type DocumentContent, type Party } from "./content"
import { INVOICE_TEXT } from "./format"
import { renderDocumentPdf } from "./pdf"

/*
 * Issuing GST documents (#90). One tax invoice per package (seller order),
 * in the seller's name (the seller is the supplier), issued when the seller
 * prints it for the box (#115) or when the package ships (#91), then frozen. Corrections are credit notes.
 * PDFs are encrypted into private storage and served only through the
 * owner's /store/v1 route and admin.
 */

type Row = Record<string, any>

export type InvoiceRow = { id: string; seller_id: string; order_id: string; order_group_id: string | null; number: string; invoice_date: string; issued_at: Date | string; total: unknown; taxable_value: unknown; tax_total: unknown; content: DocumentContent; file_key: string | null }
export type CreditNoteRow = { id: string; invoice_id: string; seller_id: string; order_id: string; number: string; note_date: string; reason: string; source_id: string | null; total: unknown; content: DocumentContent; file_key: string | null }

const ORDER_FIELDS = [
  "id",
  "status",
  "canceled_at",
  "currency_code",
  "created_at",
  // Order totals asked for so Medusa works out each line's and method's totals.
  "total",
  "tax_total",
  "item_total",
  "shipping_total",
  "items.id",
  "items.title",
  "items.product_title",
  "items.variant_title",
  "items.quantity",
  "items.total",
  "items.tax_total",
  "items.tax_lines.code",
  "items.tax_lines.rate",
  "items.variant.hs_code",
  "items.product.hs_code",
  "shipping_methods.total",
  "shipping_methods.tax_total",
  "shipping_methods.tax_lines.code",
  "shipping_methods.tax_lines.rate",
  "shipping_address.*",
  "billing_address.*",
  "seller.id",
  "seller.display_name",
  "seller.legal_name",
  "seller.state",
  "seller.gstin_encrypted",
  "seller.addresses.type",
  "seller.addresses.address_1",
  "seller.addresses.address_2",
  "seller.addresses.city",
  "seller.addresses.state",
  "seller.addresses.pincode",
  "package_shipment.shipped_at",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.canceled_at",
]

const lines = (...parts: unknown[]) => parts.map((p) => clean(p)).filter(Boolean)

function addressParty(a: Row | null | undefined, gstin: string | null): Party | null {
  if (!a) return null
  const state = clean(a.province, 10).toUpperCase().replace(/^IN-/, "")
  return {
    name: clean([a.first_name, a.last_name].filter(Boolean).join(" "), 120),
    company: clean(a.company, 120) || null,
    gstin,
    address: lines(a.address_1, a.address_2, [a.city, a.postal_code].filter(Boolean).join(" ")),
    state,
    state_label: gstStateLabel(state),
  }
}

/** Builds the invoice content from the seller order as Medusa priced and taxed it. */
export function invoiceContent(order: Row, n: { number: string; date: string; financial_year: string }, orderNumber: string | null): Omit<DocumentContent, "type" | "title"> {
  const seller = order.seller as Row
  const sellerName = clean(seller.legal_name || seller.display_name, 120)
  const addr = ((seller.addresses ?? []) as Row[]).find((a) => a?.type === "registered") ?? ((seller.addresses ?? []) as Row[]).find((a) => a?.type === "pickup")
  const sellerState = clean(seller.state ?? addr?.state, 10).toUpperCase()
  const billingGstin = typeof order.billing_address?.metadata?.gstin === "string" ? clean(order.billing_address.metadata.gstin, 15) : null
  const shipTo = addressParty(order.shipping_address, null)
  const buyer = addressParty(order.billing_address ?? order.shipping_address, billingGstin) ?? shipTo
  if (!buyer || !shipTo) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The order has no address to invoice.")
  const docLines: DocLine[] = ((order.items ?? []) as Row[]).filter(Boolean).map((i) =>
    docLine("item", {
      title: clean(i.product_title ?? i.title, 120),
      variant: clean(i.variant_title, 60) || null,
      hsn: clean(i.variant?.hs_code || i.product?.hs_code, 8) || null,
      quantity: Number(i.quantity),
      total: Number(i.total ?? 0),
      tax_total: Number(i.tax_total ?? 0),
      tax_lines: ((i.tax_lines ?? []) as Row[]).map((t) => ({ code: String(t.code), rate: Number(t.rate) })),
    })
  )
  for (const m of (order.shipping_methods ?? []) as Row[]) {
    const d = m && deliveryLine({ total: Number(m.total ?? 0), tax_total: Number(m.tax_total ?? 0), tax_lines: ((m.tax_lines ?? []) as Row[]).map((t) => ({ code: String(t.code), rate: Number(t.rate) })) })
    if (d) docLines.push(d)
  }
  return {
    version: 1,
    number: n.number,
    date: n.date,
    financial_year: n.financial_year,
    order_number: orderNumber,
    supplier: {
      name: sellerName,
      trade_name: clean(seller.display_name, 120),
      company: null,
      gstin: null,
      gstin_encrypted: seller.gstin_encrypted ? String(seller.gstin_encrypted) : null,
      address: addr ? lines(addr.address_1, addr.address_2, [addr.city, addr.pincode].filter(Boolean).join(" ")) : [],
      state: sellerState,
      state_label: gstStateLabel(sellerState),
    },
    buyer,
    ship_to: shipTo,
    // Goods: the place of supply is where they are delivered.
    place_of_supply: shipTo.state_label,
    lines: docLines,
    totals: totalsOf(docLines),
    texts: textsFor(sellerName),
  }
}

async function loadOrder(container: MedusaContainer, orderId: string): Promise<Row | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: orderId } })
  return (data[0] as Row | undefined) ?? null
}

export const invoiceKey = (sellerId: string, id: string) => `invoices/${sellerId}/${id}.pdf`

async function storePdf(container: MedusaContainer, kind: "invoice" | "credit_note", row: { id: string; seller_id: string; content: DocumentContent }) {
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  const key = invoiceKey(row.seller_id, row.id)
  const pdf = await renderDocumentPdf(row.content)
  await getPrivateStorage().put(key, encryptFile(pdf, key), "application/octet-stream")
  if (kind === "invoice") await svc.updateInvoices({ id: row.id, file_key: key })
  else await svc.updateCreditNotes({ id: row.id, file_key: key })
  return pdf
}

/**
 * Issues the package's invoice once (a second call returns the first).
 * Only for a grouped seller order that is packed or shipped and isn't cancelled,
 * whose seller has a GSTIN on file.
 */
export async function issuePackageInvoice(container: MedusaContainer, orderId: string, now = new Date()): Promise<InvoiceRow> {
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  const [existing] = await svc.listInvoices({ order_id: orderId }, { take: 1 })
  if (existing) return existing as unknown as InvoiceRow
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [allocation] = await groups.listPaymentAllocations({ order_id: orderId }, { relations: ["order_group"] })
  if (!allocation?.order_group) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  const order = await loadOrder(container, orderId)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  if (order.status === "canceled" || order.canceled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A cancelled package gets no invoice.")
  const packed = !!order.package_shipment?.shipped_at || ((order.fulfillments ?? []) as Row[]).some((f) => (f?.packed_at || f?.shipped_at) && !f.canceled_at)
  if (!packed) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The invoice is issued once the package is packed.")
  const seller = order.seller as Row | undefined
  if (!seller?.id) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package has no seller.")
  if (!seller.gstin_encrypted) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The seller has no GSTIN on file, so no tax invoice can be issued.")
  const state = String(seller.state ?? "").toUpperCase()
  const orderNumber = groupNumber((allocation.order_group as Row).display_id)
  let row: InvoiceRow
  try {
    row = await svc.issueDocument<InvoiceRow>("invoice", {
      seller_id: seller.id,
      state,
      at: now,
      build: (n) => {
        const content: DocumentContent = { ...invoiceContent(order, n, orderNumber), type: "invoice", title: INVOICE_TEXT.invoice_title }
        return {
          seller_id: seller.id,
          order_id: orderId,
          order_group_id: (allocation.order_group as Row).id,
          number: n.number,
          financial_year: n.financial_year,
          sequence: n.sequence,
          invoice_date: n.date,
          issued_at: now,
          place_of_supply: content.place_of_supply,
          currency_code: String(order.currency_code ?? "inr"),
          taxable_value: content.totals.taxable_value,
          tax_total: content.totals.tax_total,
          total: content.totals.total,
          content,
        }
      },
    })
  } catch (e) {
    // Issued at the same moment by another run (unique per package): return that one.
    const [again] = await svc.listInvoices({ order_id: orderId }, { take: 1 })
    if (again) return again as unknown as InvoiceRow
    throw e
  }
  // The PDF is made now; if storing it fails it is made on the first download instead.
  await storePdf(container, "invoice", row).catch((e) =>
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Invoice ${row.id}: PDF not stored yet (${(e as Error).message}).`)
  )
  return row
}

/** The document's PDF (decrypted), made and stored now if it wasn't yet. */
export async function documentPdf(container: MedusaContainer, kind: "invoice" | "credit_note", row: { id: string; seller_id: string; content: DocumentContent; file_key: string | null }): Promise<Buffer> {
  if (row.file_key) return decryptFile(await getPrivateStorage().get(row.file_key), row.file_key)
  return storePdf(container, kind, row)
}

export type CreditInput = {
  invoice_id: string
  reason: string
  /** e.g. the return or cancellation it is for: the same source is credited once. */
  source_id?: string | null
  /** Invoice line index and quantity to credit; omitted = the whole invoice. */
  lines?: { line: number; quantity: number }[]
  include_delivery?: boolean
}

/**
 * Issues a credit note against an invoice (the only correction allowed).
 * Never more than what is left on the invoice after earlier credit notes.
 */
export async function issueCreditNote(container: MedusaContainer, input: CreditInput, now = new Date()): Promise<CreditNoteRow> {
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  if (input.source_id) {
    const [seen] = await svc.listCreditNotes({ source_id: input.source_id }, { take: 1 })
    if (seen) return seen as unknown as CreditNoteRow
  }
  const [invoice] = (await svc.listInvoices({ id: input.invoice_id }, { take: 1 })) as unknown as InvoiceRow[]
  if (!invoice) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Invoice not found.")
  const reason = clean(input.reason, 200)
  if (!reason) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why the credit note is issued.")
  const earlier = (await svc.listCreditNotes({ invoice_id: invoice.id }, { select: ["total", "content"] })) as unknown as { total: unknown; content: DocumentContent }[]
  let picked: DocLine[]
  try {
    picked = creditLines(invoice.content.lines, input.lines, input.include_delivery ?? !input.lines, creditedBefore(earlier.map((c) => c.content)))
  } catch (e) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, (e as Error).message)
  }
  if (!picked.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Nothing left to credit.")
  const totals = totalsOf(picked)
  const credited = earlier.reduce((a, c) => a + Math.round(Number(c.total) * 100), 0)
  if (credited + Math.round(totals.total * 100) > Math.round(Number(invoice.total) * 100)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "That is more than is left on the invoice after earlier credit notes.")
  }
  const state = invoice.content.supplier.state
  const row = await svc.issueDocument<CreditNoteRow>("credit_note", {
    seller_id: invoice.seller_id,
    state,
    at: now,
    build: (n) => {
      const content: DocumentContent = {
        ...invoice.content,
        type: "credit_note",
        title: INVOICE_TEXT.credit_note_title,
        number: n.number,
        date: n.date,
        financial_year: n.financial_year,
        lines: picked,
        totals,
        against: { invoice_number: invoice.number, invoice_date: invoice.invoice_date, reason },
      }
      return {
        invoice_id: invoice.id,
        seller_id: invoice.seller_id,
        order_id: invoice.order_id,
        number: n.number,
        financial_year: n.financial_year,
        sequence: n.sequence,
        note_date: n.date,
        issued_at: now,
        reason,
        source_id: input.source_id ?? null,
        taxable_value: totals.taxable_value,
        tax_total: totals.tax_total,
        total: totals.total,
        content,
      }
    },
  })
  await storePdf(container, "credit_note", row).catch(() => undefined)
  return row
}

/** Invoice and credit notes of one package, for the shopper's order page and admin. */
export async function packageDocuments(container: MedusaContainer, orderId: string) {
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  const [invoice] = (await svc.listInvoices({ order_id: orderId }, { take: 1 })) as unknown as InvoiceRow[]
  const notes = invoice ? ((await svc.listCreditNotes({ invoice_id: invoice.id }, { order: { issued_at: "ASC" } })) as unknown as CreditNoteRow[]) : []
  return { invoice: invoice ?? null, credit_notes: notes }
}

/** Shipped packages from the last 30 days without an invoice (the subscriber failed or the seller's GSTIN was missing): issue them. */
export async function issueMissingInvoices(container: MedusaContainer, now = new Date()) {
  const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  const shipped = await tracking.listPackageShipments({ shipped_at: { $gte: new Date(now.getTime() - 30 * 86_400_000), $lte: new Date(now.getTime() - 5 * 60_000) } }, { select: ["order_id"], take: 500, order: { shipped_at: "ASC" } })
  if (!shipped.length) return { issued: 0, failed: 0 }
  const have = new Set((await svc.listInvoices({ order_id: shipped.map((s) => s.order_id) }, { select: ["order_id"] })).map((i) => i.order_id))
  let issued = 0
  let failed = 0
  for (const s of shipped.filter((s) => !have.has(s.order_id))) {
    try {
      await issuePackageInvoice(container, s.order_id, now)
      issued++
    } catch {
      failed++
    }
  }
  return { issued, failed }
}

/** A packed package that is cancelled after its invoice was printed: the whole invoice is credited, once. */
export async function creditCancelledPackage(container: MedusaContainer, orderId: string, cancellationId: string, now = new Date()) {
  const { invoice } = await packageDocuments(container, orderId)
  if (!invoice) return null
  return issueCreditNote(container, { invoice_id: invoice.id, reason: "Order cancelled before dispatch", source_id: cancellationId }, now)
}

/** Cancelled packages from the last 30 days whose invoice wasn't credited (the cancellation's own try failed): credit them. */
export async function creditMissedCancellations(container: MedusaContainer, now = new Date()) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const svc = container.resolve(INVOICING_MODULE) as InvoicingModuleService
  const cancelled = await care.listPackageCancellations({ status: "cancelled", stage: "packed", decided_at: { $gte: new Date(now.getTime() - 30 * 86_400_000) } }, { select: ["id", "order_id"], take: 500, order: { decided_at: "DESC" } })
  if (!cancelled.length) return { credited: 0, failed: 0 }
  const invoiced = new Set((await svc.listInvoices({ order_id: cancelled.map((c) => c.order_id) }, { select: ["order_id"], take: 500 })).map((i) => i.order_id))
  const noted = new Set((await svc.listCreditNotes({ source_id: cancelled.map((c) => c.id) }, { select: ["source_id"], take: 500 })).map((n) => n.source_id))
  let credited = 0
  let failed = 0
  for (const c of cancelled.filter((c) => invoiced.has(c.order_id) && !noted.has(c.id))) {
    try {
      await creditCancelledPackage(container, c.order_id, c.id, now)
      credited++
    } catch {
      failed++
    }
  }
  return { credited, failed }
}
