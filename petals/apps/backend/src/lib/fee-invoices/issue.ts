import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { PAYOUT_MODULE } from "../../modules/payout"
import type { FeeDocumentInput } from "../../modules/payout/service"
import type PayoutModuleService from "../../modules/payout/service"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"
import { FEE_GST_PERCENT } from "../fees"
import { clean, type DocumentContent } from "../invoicing/content"
import { renderDocumentPdf } from "../invoicing/pdf"
import { indiaDay, pg } from "../payouts/run"
import { decrypt } from "../sensitive-data"
import { feeDocument, feeSupplier, type FeeBuyer, type FeeSums } from "./content"

/*
 * Monthly fee invoices (#123). From the 1st, every seller gets one GST
 * invoice for the fees that went on their ledger the month before. Fees
 * given back for an order of an earlier month are a credit note against that
 * month's invoice. Nothing is issued until our own GSTIN, legal name and
 * address are set; the months that waited are then issued, oldest first.
 */

const FEE_TYPES = ["commission", "fixed_fee", "gst_on_fees"]
const paise = (n: unknown) => Math.round(Number(n) * 100)
const MONTH = "to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM')"

const PENDING = `
  select m.seller_id, m.month from (
    select distinct seller_id, ${MONTH} as month from payout_ledger_entry
    where type = any(?) and deleted_at is null
  ) m
  where m.month < ?
    and not exists (select 1 from fee_document d where d.seller_id = m.seller_id and d.month = m.month and d.created_by is null and d.deleted_at is null)
  order by m.month, m.seller_id
  limit 500`

// One row per order: its fees that month (negative: charged), and the month they were first charged.
const FEES = `
  select e.order_id,
    sum(e.amount) filter (where e.type = 'commission') as commission,
    sum(e.amount) filter (where e.type = 'fixed_fee') as fixed_fee,
    sum(e.amount) filter (where e.type = 'gst_on_fees') as gst,
    (select min(to_char(f.created_at at time zone 'Asia/Kolkata', 'YYYY-MM')) from payout_ledger_entry f
      where f.order_id = e.order_id and f.type = any(?) and f.amount < 0 and f.deleted_at is null) as first_month
  from payout_ledger_entry e
  where e.seller_id = ? and e.type = any(?) and ${MONTH.replace("created_at", "e.created_at")} = ? and e.deleted_at is null
  group by e.order_id`

async function buyer(container: MedusaContainer, sellerId: string): Promise<FeeBuyer> {
  const s = await (container.resolve(SELLER_MODULE) as SellerModuleService).retrieveSeller(sellerId, { relations: ["addresses"] })
  const list = (s.addresses ?? []).filter((a) => !!a)
  const a = list.find((x) => x!.type === "registered") ?? list.find((x) => x!.type === "pickup")
  const state = clean(s.state ?? a?.state, 10).toUpperCase()
  if (!state) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The seller's state is missing.")
  return {
    id: s.id,
    name: clean(s.legal_name || s.display_name, 120),
    trade_name: clean(s.display_name, 120),
    address: a ? [a.address_1, a.address_2, [a.city, a.pincode].filter(Boolean).join(" ")].map((l) => clean(l)).filter(Boolean) : [],
    state,
    gstin_encrypted: s.gstin_encrypted,
  }
}

async function monthDocuments(container: MedusaContainer, sellerId: string, month: string): Promise<FeeDocumentInput[]> {
  const us = feeSupplier()!
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const { rows } = await pg(container).raw(FEES, [FEE_TYPES, sellerId, FEE_TYPES, month])
  const earlier = [...new Set(rows.map((r) => r.first_month as string).filter((m) => m && m < month))]
  const [seller, invoices] = await Promise.all([
    buyer(container, sellerId),
    svc.listFeeDocuments({ seller_id: sellerId, type: "invoice", month: earlier }, { select: ["id", "number", "date", "month"], take: earlier.length + 1 }),
  ])
  const invoiceOf = new Map(invoices.map((i) => [i.month, i] as const))
  /** "" is this month's invoice; else the invoice a credit note is against. In paise, charged is positive. */
  const groups = new Map<string, FeeSums>()
  for (const r of rows) {
    const back = paise(r.commission ?? 0) + paise(r.fixed_fee ?? 0) > 0
    const key = back && invoiceOf.has(r.first_month) ? (r.first_month as string) : ""
    const g = groups.get(key) ?? { commission: 0, fixed_fee: 0, gst: 0 }
    const sign = key ? 1 : -1
    groups.set(key, { commission: g.commission + sign * paise(r.commission ?? 0), fixed_fee: g.fixed_fee + sign * paise(r.fixed_fee ?? 0), gst: g.gst + sign * paise(r.gst ?? 0) })
  }
  return [...groups]
    .filter(([, g]) => g.commission + g.fixed_fee > 0)
    .map(([key, g]) => {
      const sums = { commission: g.commission / 100, fixed_fee: g.fixed_fee / 100, gst: g.gst / 100 }
      const i = invoiceOf.get(key)
      return feeDocument(us, seller, sums, {
        month,
        idempotency_key: `${sellerId}:${month}:${i?.id ?? "invoice"}`,
        ...(i ? { against: { id: i.id, number: i.number, date: i.date, reason: "Fees given back for returned items" } } : {}),
      })
    })
}

/** Issues every month that has ended and has no document yet. Safe to repeat. */
export async function issueFeeInvoices(container: MedusaContainer, now = new Date()) {
  if (!feeSupplier()) return { issued: 0, failed: 0, waiting: true }
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const { rows } = await pg(container).raw(PENDING, [FEE_TYPES, indiaDay(now).slice(0, 7)])
  let issued = 0
  let failed = 0
  for (const { seller_id, month } of rows) {
    try {
      const docs = await monthDocuments(container, seller_id, month)
      if (docs.length) issued += await svc.issueMonth(seller_id, month, docs, now)
    } catch (e) {
      failed++
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Fee invoice of ${month} for ${seller_id} failed: ${(e as Error).message}`)
    }
  }
  return { issued, failed, waiting: false }
}

const page = { limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).max(100_000).default(0) }
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Choose a month, like 2026-12.")

/** GET /seller/v1/fee-documents query. */
export const SellerFeeDocumentsQuery = z.object({ ...page, month: month.optional() }).strict()
/** GET /admin/v1/fee-documents query. */
export const AdminFeeDocumentsQuery = SellerFeeDocumentsQuery.extend({ seller_id: z.string().regex(/^sel_[A-Za-z0-9]{1,60}$/).optional() }).strict()
export type FeeDocumentsQueryType = z.infer<typeof AdminFeeDocumentsQuery>

/** POST /admin/v1/fee-documents/:id/credit body. */
export const AdminCreditFees = z
  .object({
    /** ₹ before GST; the GST on it is credited too. */
    amount: z.number().min(0.01).max(10_000_000).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use at most 2 decimals."),
    reason: z.string().trim().min(1).max(100).refine((v) => !/[<>\u0000-\u001f]/.test(v), "Use plain text."),
    idempotency_key: z.string().uuid(),
  })
  .strict()
export type AdminCreditFeesType = z.infer<typeof AdminCreditFees>

/** Fee invoices and credit notes, newest first; of one seller when given one. */
export async function listFeeDocuments(container: MedusaContainer, { limit, offset, month: m, seller_id }: FeeDocumentsQueryType) {
  const [rows, count] = await (container.resolve(PAYOUT_MODULE) as PayoutModuleService).listAndCountFeeDocuments(
    { ...(seller_id ? { seller_id } : {}), ...(m ? { month: m } : {}) },
    { select: ["id", "seller_id", "type", "month", "invoice_id", "number", "date", "taxable_value", "tax_total", "total", "created_at"], order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset }
  )
  return {
    documents: rows.map((d) => ({ id: d.id, type: d.type, month: d.month, invoice_id: d.invoice_id, number: d.number, date: d.date, taxable_value: Number(d.taxable_value), tax_total: Number(d.tax_total), total: Number(d.total), seller_id: d.seller_id })),
    count,
    limit,
    offset,
  }
}

async function find(container: MedusaContainer, id: string, sellerId?: string) {
  const [d] = /^fdoc_[A-Za-z0-9]{1,60}$/.test(id) ? await (container.resolve(PAYOUT_MODULE) as PayoutModuleService).listFeeDocuments({ id, ...(sellerId ? { seller_id: sellerId } : {}) }, { take: 1 }) : []
  if (!d) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Document not found.")
  return d
}

/** The PDF, made from the frozen content. Of this seller only, when given one. */
export async function feeDocumentPdf(container: MedusaContainer, id: string, sellerId?: string) {
  const d = await find(container, id, sellerId)
  const content = d.content as unknown as DocumentContent
  const gstin = d.buyer_gstin_encrypted ? decrypt(d.buyer_gstin_encrypted) : null
  return { name: `fee-${d.type === "invoice" ? "invoice" : "credit-note"}-${d.number}`, pdf: await renderDocumentPdf({ ...content, buyer: { ...content.buyer, gstin } }) }
}

/** Our team gives back part of a fee invoice: a credit note, and the amount on the seller's next payout. */
export async function creditFeeInvoice(container: MedusaContainer, id: string, input: AdminCreditFeesType, userId: string, now = new Date()) {
  const invoice = await find(container, id)
  const us = feeSupplier()
  if (invoice.type !== "invoice") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only an invoice can be credited.")
  if (!us) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Add our GSTIN, legal name and address first.")
  const gst = Math.round((paise(input.amount) * FEE_GST_PERCENT) / 100) / 100
  const doc = feeDocument(us, { ...(await buyer(container, invoice.seller_id)), gstin_encrypted: invoice.buyer_gstin_encrypted }, { commission: input.amount, fixed_fee: 0, gst }, {
    month: indiaDay(now).slice(0, 7),
    created_by: userId,
    idempotency_key: input.idempotency_key,
    against: { id: invoice.id, number: invoice.number, date: invoice.date, reason: input.reason },
  })
  const saved = await (container.resolve(PAYOUT_MODULE) as PayoutModuleService).creditFees({ ...doc, invoice_id: invoice.id, created_by: userId }, input.reason, now)
  if (!saved) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "That is more than what is left on this invoice.")
  return saved
}
