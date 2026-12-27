import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import Payout from "./models/payout"
import PayoutLedgerEntry from "./models/payout-ledger-entry"
import PayoutSettlement from "./models/payout-settlement"
import type { LedgerType, PayoutStatus } from "./types"

export type SettlementInput = { order_id: string; seller_id: string; outcome: "delivered" | "undelivered" | "cancelled"; net: number; amounts: Partial<Record<LedgerType, number>>; checked_at: Date }
export type PayoutInput = { seller_id: string; day: string; provider: string; bank_account_id: string; bank_last4: string }
export type PayoutMove = { status: PayoutStatus; updated_by: string; reference?: string | null; note?: string | null; paid_at?: Date; bank_account_id?: string; bank_last4?: string }

const paise = (n: unknown) => Math.round(Number(n) * 100)

class PayoutModuleService extends MedusaService({ Payout, PayoutLedgerEntry, PayoutSettlement }) {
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
    await em.execute("update payout_ledger_entry set payout_id = ?, updated_at = now() where seller_id = ? and payout_id is null and deleted_at is null", [payout.id, input.seller_id], "run")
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

  private async lockSeller(em: EntityManager, sellerId: string) {
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`sbm-payout:${sellerId}`], "all")
  }
}

export default PayoutModuleService
