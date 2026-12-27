import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PAYOUT_MODULE } from "../../modules/payout"
import type PayoutModuleService from "../../modules/payout/service"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"
import { UNDELIVERED_STATUSES } from "../order-care/undelivered"
import { loadSettlements } from "./load"
import { activePayoutProvider } from "./provider"
import { settleOrder } from "./settlement"

/*
 * The daily payout run (#121): orders whose outcome is final go on their
 * seller's ledger, then every seller who is owed money gets one payout.
 * Safe to run twice: an order is settled once, a seller is paid once a day,
 * and only for ledger rows no payout has paid yet.
 */

type Knex = { raw: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }> }
export const pg = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Knex

const BATCH = 100
/** The day in India, YYYY-MM-DD. */
export const indiaDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)

// Not settled yet and over (delivered, cancelled, or never arriving), or settled before one of its returns changed.
const DUE = `
  select t.order_id
  from order_terms t
  join "order" o on o.id = t.order_id and o.deleted_at is null
  left join payout_settlement ps on ps.order_id = t.order_id and ps.deleted_at is null
  where t.deleted_at is null and t.seller_id is not null and t.order_id > ?
    and case when ps.id is not null
      then exists (select 1 from package_return r where r.order_id = t.order_id and r.deleted_at is null and r.updated_at > ps.checked_at)
      else o.canceled_at is not null
        or exists (select 1 from package_shipment s where s.order_id = t.order_id and s.deleted_at is null and s.package_status = any(?))
        or exists (select 1 from order_fulfillment ofl join fulfillment f on f.id = ofl.fulfillment_id and f.deleted_at is null and f.canceled_at is null
                   where ofl.order_id = t.order_id and ofl.deleted_at is null and f.delivered_at is not null)
    end
  order by t.order_id
  limit ${BATCH}`

/** Puts every order that is due on its seller's ledger. One failing order never stops the rest. */
export async function settleDueOrders(container: MedusaContainer, now = new Date()) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  let settled = 0
  let failed = 0
  for (let after = ""; ; ) {
    // Taken before reading, so a return that changes meanwhile is looked at again.
    const checkedAt = new Date()
    const { rows } = await pg(container).raw(DUE, [after, UNDELIVERED_STATUSES])
    if (!rows.length) return { settled, failed }
    after = rows[rows.length - 1].order_id
    for (const c of await loadSettlements(container, rows.map((r) => r.order_id))) {
      if (!c.due_at || c.due_at > now) continue
      try {
        const { net, amounts } = settleOrder(c.order, c.outcome)
        await svc.settle({ order_id: c.order_id, seller_id: c.seller_id, outcome: c.outcome.kind, net, amounts, checked_at: checkedAt })
        settled++
      } catch (e) {
        failed++
        container.resolve(ContainerRegistrationKeys.LOGGER).error(`Payout settlement of ${c.order_id} failed: ${(e as Error).message}`)
      }
    }
  }
}

export type HoldReason = "bank_check" | "no_bank" | "suspended"

/** Why a seller can't be paid now, or null. */
export async function payoutHolds(container: MedusaContainer, sellerIds: string[], now = new Date()) {
  const sellers = container.resolve(SELLER_MODULE) as SellerModuleService
  const [rows, changes] = await Promise.all([
    sellers.listSellers({ id: sellerIds }, { select: ["id", "display_name", "status", "payouts_held_until"], relations: ["bank_accounts"], take: sellerIds.length }),
    sellers.listSellerChanges({ seller_id: sellerIds, kind: "bank", status: "pending" }, { select: ["seller_id"], take: sellerIds.length }),
  ])
  const pending = new Set(changes.map((c) => c.seller_id))
  return new Map(
    rows.map((s) => {
      const bank = (s.bank_accounts ?? []).find((b) => b?.is_active) ?? null
      const hold: HoldReason | null =
        s.status === "suspended" ? "suspended" : pending.has(s.id) || (s.payouts_held_until && new Date(s.payouts_held_until) > now) ? "bank_check" : !bank ? "no_bank" : null
      return [s.id, { name: s.display_name, hold, bank: bank ? { id: bank.id, last4: bank.account_last4 } : null }]
    })
  )
}

/** Hands a payout to its provider. A provider that fails leaves the payout failed, for a person to try again. */
export async function sendPayout(container: MedusaContainer, id: string) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const p = await svc.retrievePayout(id)
  try {
    const sent = await activePayoutProvider.send({ payout_id: p.id, seller_id: p.seller_id, amount: Number(p.amount), bank_account_id: p.bank_account_id })
    await svc.updatePayouts({ id, status: sent.status, provider: activePayoutProvider.id, reference: sent.reference, note: null })
  } catch (e) {
    await svc.updatePayouts({ id, status: "failed", note: String((e as Error).message).slice(0, 300) })
  }
}

/** One payout for every seller who is owed money and isn't on hold. */
export async function payDueBalances(container: MedusaContainer, now = new Date()) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const day = indiaDay(now)
  let paid = 0
  let held = 0
  for (let after = ""; ; ) {
    const { rows } = await pg(container).raw(
      `select seller_id from payout_ledger_entry where payout_id is null and deleted_at is null and seller_id > ? group by seller_id having sum(amount) > 0 order by seller_id limit ${BATCH}`,
      [after]
    )
    if (!rows.length) return { paid, held }
    after = rows[rows.length - 1].seller_id
    const holds = await payoutHolds(container, rows.map((r) => r.seller_id), now)
    for (const { seller_id } of rows) {
      const s = holds.get(seller_id)
      if (!s?.bank || s.hold) {
        held++
        continue
      }
      const id = await svc.payBalance({ seller_id, day, provider: activePayoutProvider.id, bank_account_id: s.bank.id, bank_last4: s.bank.last4 })
      if (!id) continue
      paid++
      await sendPayout(container, id)
    }
  }
}

export async function runPayouts(container: MedusaContainer, now = new Date()) {
  return container.resolve(Modules.LOCKING).execute(
    "payout-run",
    async () => {
      const orders = await settleDueOrders(container, now)
      const payouts = await payDueBalances(container, now)
      return { settled: orders.settled, failed: orders.failed, payouts: payouts.paid, held: payouts.held }
    },
    { timeout: 30 }
  )
}
