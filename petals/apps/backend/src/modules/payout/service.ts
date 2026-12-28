import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import { documentNumber, financialYear, istDate, type DocType } from "../../lib/invoicing/format"
import FeeDocument from "./models/fee-document"
import Payout from "./models/payout"
import PayoutLedgerEntry from "./models/payout-ledger-entry"
import PayoutSettlement from "./models/payout-settlement"
import type { LedgerType, PayoutStatus } from "./types"

export type SettlementInput = { order_id: string; seller_id: string; outcome: "delivered" | "undelivered" | "cancelled"; net: number; amounts: Partial<Record<LedgerType, number>>; checked_at: Date }
export type PayoutInput = { seller_id: string; day: string; provider: string; bank_account_id: string; bank_last4: string }
export type PayoutMove = { status: PayoutStatus; updated_by: string; reference?: string | null; note?: string | null; paid_at?: Date; bank_account_id?: string; bank_last4?: string }

export type DocumentNumber = { number: string; date: string; financial_year: string }
/** A fee document without its number; `content` gets the number it is issued with. */
export type FeeDocumentInput = {
  type: DocType
  seller_id: string
  month: string
  invoice_id: string | null
  taxable_value: number
  tax_total: number
  total: number
  buyer_gstin_encrypted: string | null
  created_by: string | null
  idempotency_key: string
  content: (n: DocumentNumber) => Record<string, unknown>
}

/** The start of our own invoice numbers: SBMF/2627/00001, and SBMFC/2627/00001 for credit notes. */
const FEE_PREFIX = "SBMF"

const paise = (n: unknown) => Math.round(Number(n) * 100)

class PayoutModuleService extends MedusaService({ FeeDocument, Payout, PayoutLedgerEntry, PayoutSettlement }) {
  /**
   * Puts an order's amounts on the ledger, in one transaction and one at a
   * time per seller. What is already there for the order is taken off first,
   * so settling twice adds nothing and a changed outcome adds the difference.
   */
  @InjectManager()
  async settle(input: SettlementInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    return this.settle_(input, ctx)
  }

  @InjectTransactionManager()
  protected async settle_(input: SettlementInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    const em = ctx.transactionManager!
    await this.lockSeller(em, input.seller_id)
    const posted = (await em.execute("select type, sum(amount) as amount from payout_ledger_entry where order_id = ? and type <> 'adjustment' and deleted_at is null group by type", [input.order_id], "all")) as { type: LedgerType; amount: string }[]
    const before = new Map(posted.map((p) => [p.type, paise(p.amount)]))
    const types = new Set([...before.keys(), ...(Object.keys(input.amounts) as LedgerType[])])
    const rows = [...types]
      .map((type) => ({ type, change: paise(input.amounts[type] ?? 0) - (before.get(type) ?? 0) }))
      .filter((r) => r.change !== 0)
      .map((r) => ({ seller_id: input.seller_id, order_id: input.order_id, type: r.type, amount: r.change / 100 }))
    if (rows.length) await this.createPayoutLedgerEntries(rows, ctx)
    const [existing] = await this.listPayoutSettlements({ order_id: input.order_id }, { take: 1, select: ["id"] }, ctx)
    const data = { outcome: input.outcome, net: input.net, checked_at: input.checked_at }
    if (existing) await this.updatePayoutSettlements({ id: existing.id, ...data }, ctx)
    else await this.createPayoutSettlements({ ...data, order_id: input.order_id, seller_id: input.seller_id, settled_at: input.checked_at }, ctx)
    return rows.length
  }

  /**
   * Pays everything unpaid on a seller's ledger in one payout. Null when
   * nothing is owed (a negative balance waits for later sales) or this day's
   * payout exists already.
   */
  @InjectManager()
  async payBalance(input: PayoutInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<string | null> {
    return this.payBalance_(input, ctx)
  }

  @InjectTransactionManager()
  protected async payBalance_(input: PayoutInput, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<string | null> {
    const em = ctx.transactionManager!
    await this.lockSeller(em, input.seller_id)
    const key = `${input.seller_id}:${input.day}`
    const [done] = await this.listPayouts({ idempotency_key: key }, { take: 1, select: ["id"] }, ctx)
    if (done) return null
    const rows = (await em.execute("select id, order_id, amount from payout_ledger_entry where seller_id = ? and payout_id is null and deleted_at is null for update", [input.seller_id], "all")) as { id: string; order_id: string | null; amount: string }[]
    const total = rows.reduce((a, r) => a + paise(r.amount), 0)
    if (total <= 0) return null
    const payout = await this.createPayouts({ ...input, amount: total / 100, orders: new Set(rows.map((r) => r.order_id).filter(Boolean)).size, idempotency_key: key }, ctx)
    // Only the rows added up above: an adjustment saved in the meantime stays unpaid and goes into the next payout.
    await em.execute(`update payout_ledger_entry set payout_id = ?, updated_at = now() where id in (${rows.map(() => "?").join(",")})`, [payout.id, ...rows.map((r) => r.id)], "run")
    await this.createPayoutLedgerEntries({ seller_id: input.seller_id, type: "payout", amount: -total / 100, payout_id: payout.id }, ctx)
    return payout.id
  }

  /** Changes a payout only while it still has the status it was read with. Returns whether it did. */
  @InjectManager()
  async movePayout(id: string, from: PayoutStatus, to: PayoutMove, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<boolean> {
    return this.movePayout_(id, from, to, ctx)
  }

  @InjectTransactionManager()
  protected async movePayout_(id: string, from: PayoutStatus, to: PayoutMove, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<boolean> {
    const rows = (await ctx.transactionManager!.execute("select id from payout where id = ? and status = ? and deleted_at is null for update", [id, from], "all")) as unknown[]
    if (!rows.length) return false
    await this.updatePayouts({ id, ...to }, ctx)
    return true
  }

  /** Issues a seller's documents for one month together. None when the month was issued already. */
  @InjectManager()
  async issueMonth(sellerId: string, month: string, docs: FeeDocumentInput[], at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    return this.issueMonth_(sellerId, month, docs, at, ctx)
  }

  @InjectTransactionManager()
  protected async issueMonth_(sellerId: string, month: string, docs: FeeDocumentInput[], at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    await this.lockDocuments(ctx.transactionManager!)
    const [done] = await this.listFeeDocuments({ seller_id: sellerId, month, created_by: null }, { take: 1, select: ["id"] }, ctx)
    if (done) return 0
    for (const d of docs) await this.numbered(d, at, ctx)
    return docs.length
  }

  /**
   * Our team credits part of a fee invoice: the credit note and the money back
   * on the seller's ledger, together. Null when more is asked than is left.
   */
  @InjectManager()
  async creditFees(doc: FeeDocumentInput & { invoice_id: string; created_by: string }, note: string, at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<{ id: string; number: string } | null> {
    return this.creditFees_(doc, note, at, ctx)
  }

  @InjectTransactionManager()
  protected async creditFees_(doc: FeeDocumentInput & { invoice_id: string; created_by: string }, note: string, at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<{ id: string; number: string } | null> {
    await this.lockDocuments(ctx.transactionManager!)
    const [same] = await this.listFeeDocuments({ idempotency_key: doc.idempotency_key }, { take: 1, select: ["id", "number"] }, ctx)
    if (same) return { id: same.id, number: same.number }
    // Plain SQL: reading amounts through the ORM here would write them back, which the frozen row refuses.
    const [{ left }] = (await ctx.transactionManager!.execute(
      "select coalesce(sum(case when type = 'invoice' then taxable_value else -taxable_value end), 0) as \"left\" from fee_document where (id = ? or invoice_id = ?) and deleted_at is null",
      [doc.invoice_id, doc.invoice_id],
      "all"
    )) as { left: string }[]
    if (paise(doc.taxable_value) > paise(left)) return null
    const saved = await this.numbered(doc, at, ctx)
    await this.createPayoutLedgerEntries({ seller_id: doc.seller_id, type: "adjustment", amount: doc.total, note: `Credit note ${saved.number}: ${note}`, created_by: doc.created_by, idempotency_key: saved.id }, ctx)
    return { id: saved.id, number: saved.number }
  }

  /** The next number and the document in the same transaction, so the series has no gaps. */
  private async numbered({ content, ...doc }: FeeDocumentInput, at: Date, ctx: Context<EntityManager>) {
    const fy = financialYear(at)
    const [{ last }] = (await ctx.transactionManager!.execute("select coalesce(max(sequence), 0)::int as last from fee_document where type = ? and financial_year = ?", [doc.type, fy], "all")) as { last: number }[]
    const n: DocumentNumber = { number: documentNumber(doc.type, FEE_PREFIX, fy, last + 1), date: istDate(at), financial_year: fy }
    return this.createFeeDocuments({ ...doc, ...n, sequence: last + 1, content: content(n) }, ctx)
  }

  /** One fee document at a time, whoever it is for: they share one series. */
  private async lockDocuments(em: EntityManager) {
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", ["sbm-fee-document"], "all")
  }

  private async lockSeller(em: EntityManager, sellerId: string) {
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`sbm-payout:${sellerId}`], "all")
  }
}

export default PayoutModuleService
