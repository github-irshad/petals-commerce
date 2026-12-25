import { generateEntityId, InjectManager, InjectTransactionManager, MedusaContext, MedusaError, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import CreditNote from "./models/credit-note"
import Invoice from "./models/invoice"
import InvoicePrefix from "./models/invoice-prefix"
import InvoiceSeries from "./models/invoice-series"
import { documentNumber, financialYear, istDate, sellerPrefix, type DocType } from "../../lib/invoicing/format"

export type IssueInput = { seller_id: string; state: string; at: Date; build: (n: Numbered) => Record<string, unknown> }
export type Numbered = { number: string; sequence: number; financial_year: string; date: string; prefix: string }

class InvoicingModuleService extends MedusaService({ InvoiceSeries, InvoicePrefix, Invoice, CreditNote }) {
  /**
   * Issues one document in a single transaction: takes the seller's next
   * number (the series row is locked by the upsert, so parallel issues wait
   * their turn), builds the document with it and saves it. If saving fails
   * (e.g. the package already has an invoice) everything rolls back,
   * including the number, so the series has no gaps.
   */
  @InjectManager()
  async issueDocument<T>(type: DocType, input: IssueInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<T> {
    return this.issueDocument_<T>(type, input, ctx)
  }

  @InjectTransactionManager()
  protected async issueDocument_<T>(type: DocType, input: IssueInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<T> {
    const em = ctx.transactionManager!
    const prefix = await this.prefixFor(em, input.seller_id, input.state)
    const fy = financialYear(input.at)
    const rows = (await em.execute(
      `insert into invoice_series (id, seller_id, financial_year, doc_type, prefix, last_number, created_at, updated_at)
       values (?, ?, ?, ?, ?, 1, now(), now())
       on conflict (seller_id, financial_year, doc_type) where deleted_at is null
       do update set last_number = invoice_series.last_number + 1, updated_at = now()
       returning last_number, prefix`,
      [generateEntityId(undefined, "iser"), input.seller_id, fy, type, prefix],
      "all"
    )) as { last_number: number; prefix: string }[]
    const sequence = Number(rows[0]?.last_number)
    if (!sequence) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Couldn't take the next document number.")
    const numbered: Numbered = { number: documentNumber(type, rows[0].prefix, fy, sequence), sequence, financial_year: fy, date: istDate(input.at), prefix: rows[0].prefix }
    const data = input.build(numbered)
    const saved = type === "invoice" ? await this.createInvoices(data as any, ctx) : await this.createCreditNotes(data as any, ctx)
    return saved as T
  }

  /** The seller's prefix, assigned once (state code + next free number in that state; one at a time per state). */
  private async prefixFor(em: EntityManager, sellerId: string, state: string): Promise<string> {
    const found = (await em.execute(`select prefix from invoice_prefix where seller_id = ? and deleted_at is null`, [sellerId], "all")) as { prefix: string }[]
    if (found[0]) return found[0].prefix
    const code = sellerPrefix(state, 1).slice(0, 2)
    await em.execute(`select pg_advisory_xact_lock(hashtext(?))`, [`sbm-invoice-prefix:${code}`], "all")
    const again = (await em.execute(`select prefix from invoice_prefix where seller_id = ? and deleted_at is null`, [sellerId], "all")) as { prefix: string }[]
    if (again[0]) return again[0].prefix
    const [{ n }] = (await em.execute(`select count(*)::int as n from invoice_prefix where prefix like ?`, [`${code}%`], "all")) as { n: number }[]
    const prefix = sellerPrefix(code, Number(n) + 1)
    await em.execute(`insert into invoice_prefix (id, seller_id, prefix, created_at, updated_at) values (?, ?, ?, now(), now())`, [generateEntityId(undefined, "ipfx"), sellerId, prefix], "all")
    return prefix
  }
}

export default InvoicingModuleService
