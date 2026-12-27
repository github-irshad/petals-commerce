import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { PAYOUT_MODULE } from "../../modules/payout"
import type PayoutModuleService from "../../modules/payout/service"
import { PAYOUT_STATUSES, type LedgerType, type PayoutStatus } from "../../modules/payout/types"
import { safeCell } from "../csv"
import { groupNumber } from "../order-group/number"
import { loadSettlements } from "./load"
import { indiaDay, payoutHolds, pg, sendPayout } from "./run"
import { settleOrder } from "./settlement"

/* What sellers and our team see of the payout ledger (#121). */

const paise = (n: unknown) => Math.round(Number(n) * 100)
const PAYOUT_ID = /^payo_[A-Za-z0-9]{1,60}$/

/** GET /seller/v1/payouts query. */
export const SellerPayoutsQuery = z
  .object({ limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).max(100_000).default(0) })
  .strict()
export type SellerPayoutsQueryType = z.infer<typeof SellerPayoutsQuery>

export const AdminPayoutsQuery = SellerPayoutsQuery.extend({ status: z.enum(PAYOUT_STATUSES).optional(), seller_id: z.string().regex(/^sel_[A-Za-z0-9]{1,60}$/).optional() }).strict()
export type AdminPayoutsQueryType = z.infer<typeof AdminPayoutsQuery>

const plain = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>\u0000-\u001f]/.test(v), "Use plain text.")

/** POST /admin/v1/payouts/:id/status body. */
export const AdminMovePayout = z.discriminatedUnion("to", [
  z.object({ to: z.literal("processing") }).strict(),
  z.object({ to: z.literal("paid"), reference: plain(60) }).strict(),
  z.object({ to: z.literal("failed"), note: plain(300) }).strict(),
  z.object({ to: z.literal("scheduled") }).strict(),
])
export type AdminMovePayoutType = z.infer<typeof AdminMovePayout>

/** POST /admin/v1/payout-adjustments body: a correction, e.g. a claim we accepted. */
export const AdminPayoutAdjustment = z
  .object({
    seller_id: z.string().regex(/^sel_[A-Za-z0-9]{1,60}$/),
    order_id: z.string().regex(/^order_[A-Za-z0-9]{1,60}$/).optional(),
    /** ₹; negative takes money off the next payout. */
    amount: z.number().min(-1_000_000).max(1_000_000).refine((n) => n !== 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Enter an amount other than 0, with at most 2 decimals."),
    note: plain(300),
    idempotency_key: z.string().uuid(),
  })
  .strict()
export type AdminPayoutAdjustmentType = z.infer<typeof AdminPayoutAdjustment>

const MOVES: Record<PayoutStatus, PayoutStatus[]> = { scheduled: ["processing", "paid", "failed"], processing: ["paid", "failed"], failed: ["scheduled"], paid: [] }

type Sums = { sales: number; fees: number; other: number }

/** Per payout: sales, our fees (GST included), and everything else taken off or added. */
async function sumsOf(container: MedusaContainer, payoutIds: string[]): Promise<Map<string, Sums>> {
  if (!payoutIds.length) return new Map()
  const { rows } = await pg(container).raw(
    `select payout_id,
       coalesce(sum(amount) filter (where type in ('sale', 'delivery', 'refund')), 0) as sales,
       coalesce(sum(amount) filter (where type in ('commission', 'fixed_fee', 'gst_on_fees')), 0) as fees,
       coalesce(sum(amount) filter (where type not in ('sale', 'delivery', 'refund', 'commission', 'fixed_fee', 'gst_on_fees', 'payout')), 0) as other
     from payout_ledger_entry where payout_id = any(?) and deleted_at is null group by payout_id`,
    [payoutIds]
  )
  return new Map(rows.map((r) => [r.payout_id, { sales: Number(r.sales), fees: Number(r.fees), other: Number(r.other) }]))
}

const NO_SUMS: Sums = { sales: 0, fees: 0, other: 0 }

// Orders of one seller that are still to be settled and can still bring money.
const WAITING = `
  select t.order_id
  from order_terms t
  join "order" o on o.id = t.order_id and o.deleted_at is null and o.canceled_at is null
  left join payout_settlement ps on ps.order_id = t.order_id and ps.deleted_at is null
  where t.seller_id = ? and t.deleted_at is null and ps.id is null
  order by t.placed_at
  limit ?`
/** More open orders than this and the amounts are of the oldest ones; the page says so. */
const MAX_WAITING = 300

/** The first night run at or after a moment: runs are at 2:30 AM in India. */
export function nextRun(at: Date): string {
  const run = new Date(`${indiaDay(at)}T02:30:00+05:30`)
  return indiaDay(at <= run ? run : new Date(run.getTime() + 86_400_000))
}

/** GET /seller/v1/payouts: the next payout, what is on hold, and past payouts. Every query is for this seller only. */
export async function sellerPayouts(container: MedusaContainer, sellerId: string, { limit, offset }: SellerPayoutsQueryType, now = new Date()) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const [{ rows: unpaid }, { rows: waiting }, holds, [payouts, count]] = await Promise.all([
    pg(container).raw("select coalesce(sum(amount), 0) as amount, count(distinct order_id)::int as orders from payout_ledger_entry where seller_id = ? and payout_id is null and deleted_at is null", [sellerId]),
    pg(container).raw(WAITING, [sellerId, MAX_WAITING + 1]),
    payoutHolds(container, [sellerId], now),
    svc.listAndCountPayouts({ seller_id: sellerId }, { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset }),
  ])
  const cases = (await loadSettlements(container, waiting.slice(0, MAX_WAITING).map((r) => r.order_id))).map((c) => ({
    net: paise(settleOrder(c.order, c.outcome).net),
    // Due already: the next run takes it.
    day: c.due_at ? nextRun(c.due_at > now ? c.due_at : now) : null,
  }))
  const balance = paise(unpaid[0].amount)
  const days = cases.map((c) => c.day).filter((d): d is string => !!d)
  const day = balance > 0 ? nextRun(now) : (days.sort()[0] ?? null)
  const inNext = cases.filter((c) => day && c.day && c.day <= day)
  const rest = cases.filter((c) => !inNext.includes(c))
  const sum = (rows: { net: number }[]) => rows.reduce((a, r) => a + r.net, 0)
  const amount = balance + sum(inNext)
  const sums = await sumsOf(container, payouts.map((p) => p.id))
  const me = holds.get(sellerId)
  return {
    next: day && amount > 0 ? { day, amount: amount / 100, orders: inNext.length + unpaid[0].orders } : null,
    /** Below zero: taken off the next payouts. */
    balance: balance / 100,
    on_hold: { amount: sum(rest) / 100, orders: rest.length, more: waiting.length > MAX_WAITING },
    hold: me?.hold ?? null,
    bank_last4: me?.bank?.last4 ?? null,
    payouts: payouts.map((p) => ({ id: p.id, day: p.day, orders: p.orders, amount: Number(p.amount), status: p.status, reference: p.reference, bank_last4: p.bank_last4, ...(sums.get(p.id) ?? NO_SUMS) })),
    count,
    limit,
    offset,
  }
}

/** The next payout for the seller dashboard. */
export async function sellerNextPayout(container: MedusaContainer, sellerId: string) {
  const { next, hold } = await sellerPayouts(container, sellerId, { limit: 1, offset: 0 })
  return next ? { day: next.day, amount: next.amount, hold } : null
}

/** GET /admin/v1/payouts. */
export async function adminPayouts(container: MedusaContainer, { limit, offset, status, seller_id }: AdminPayoutsQueryType) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const [rows, count] = await svc.listAndCountPayouts({ ...(status ? { status } : {}), ...(seller_id ? { seller_id } : {}) }, { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset })
  const [sums, sellers] = await Promise.all([sumsOf(container, rows.map((p) => p.id)), payoutHolds(container, [...new Set(rows.map((p) => p.seller_id))])])
  return {
    payouts: rows.map((p) => ({
      id: p.id,
      seller: { id: p.seller_id, name: sellers.get(p.seller_id)?.name ?? null, hold: sellers.get(p.seller_id)?.hold ?? null },
      day: p.day,
      orders: p.orders,
      amount: Number(p.amount),
      status: p.status,
      provider: p.provider,
      bank_last4: p.bank_last4,
      reference: p.reference,
      note: p.note,
      paid_at: p.paid_at,
      moves: MOVES[p.status],
      ...(sums.get(p.id) ?? NO_SUMS),
    })),
    count,
    limit,
    offset,
  }
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Payout not found.")

async function findPayout(container: MedusaContainer, id: string, sellerId?: string) {
  if (!PAYOUT_ID.test(id)) throw notFound()
  const [p] = await (container.resolve(PAYOUT_MODULE) as PayoutModuleService).listPayouts({ id, ...(sellerId ? { seller_id: sellerId } : {}) }, { take: 1 })
  if (!p) throw notFound()
  return p
}

/** Our team records what happened to a payout. Nothing here moves money. */
export async function movePayout(container: MedusaContainer, id: string, input: AdminMovePayoutType, userId: string) {
  const p = await findPayout(container, id)
  const no = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
  if (!MOVES[p.status].includes(input.to)) throw no(`A payout that is ${p.status} can't move to ${input.to}.`)
  let bank = {}
  if (input.to === "scheduled" || input.to === "processing") {
    // The seller asked for a new bank account since: never pay an old or unchecked one.
    const s = (await payoutHolds(container, [p.seller_id])).get(p.seller_id)
    if (!s?.bank || s.hold) throw no("This seller's payouts are on hold. Check their bank account first.")
    if (input.to === "processing" && s.bank.id !== p.bank_account_id) throw no("The seller has a new bank account. Mark this payout failed, then schedule it again.")
    bank = { bank_account_id: s.bank.id, bank_last4: s.bank.last4 }
  }
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  // The status is checked again in the update, so two people can't both move it.
  const moved = await svc.movePayout(id, p.status, {
    status: input.to,
    updated_by: userId,
    ...bank,
    ...(input.to === "paid" ? { reference: input.reference, paid_at: new Date(), note: null } : {}),
    ...(input.to === "failed" ? { note: input.note } : {}),
  })
  if (!moved) throw no("This payout has just been changed. Reload the page.")
  if (input.to === "scheduled") await sendPayout(container, id)
  const after = await findPayout(container, id)
  return { id, status: after.status }
}

/** A correction on a seller's ledger, paid or taken off with their next payout. The same key adds it once. */
export async function addAdjustment(container: MedusaContainer, input: AdminPayoutAdjustmentType, userId: string) {
  const svc = container.resolve(PAYOUT_MODULE) as PayoutModuleService
  const { rows } = input.order_id
    ? await pg(container).raw("select 1 from order_terms where order_id = ? and seller_id = ? and deleted_at is null", [input.order_id, input.seller_id])
    : await pg(container).raw("select 1 from seller where id = ? and deleted_at is null", [input.seller_id])
  if (!rows.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, input.order_id ? "That order isn't one of this seller's." : "Seller not found.")
  const find = async () => (await svc.listPayoutLedgerEntries({ idempotency_key: input.idempotency_key }, { take: 1 }))[0]
  let row = await find()
  if (!row) {
    try {
      row = await svc.createPayoutLedgerEntries({ ...input, order_id: input.order_id ?? null, type: "adjustment", created_by: userId })
    } catch (e) {
      // The unique key: a double click got here first.
      const first = await find()
      if (!first) throw e
      row = first
    }
  }
  return { id: row.id, amount: Number(row.amount), note: row.note }
}

// A record, so a new ledger type without a statement column doesn't compile.
const COLUMN: Record<Exclude<LedgerType, "payout">, string> = {
  sale: "Sales",
  refund: "Returned items",
  delivery: "Delivery charge (you shipped it)",
  commission: "Commission",
  fixed_fee: "Fixed fee",
  gst_on_fees: "GST on fees",
  tcs: "TCS",
  delivery_cost: "Courier to the shopper",
  return_courier: "Courier back",
  gateway: "Payment charge",
  penalty: "Other charges",
  adjustment: "Adjustments",
}
const COLUMNS = Object.entries(COLUMN) as [LedgerType, string][]

/** The statement: one line per order, amounts by kind, and a total that equals the payout. Of this seller only, when given one. */
export async function payoutStatement(container: MedusaContainer, id: string, sellerId?: string) {
  const p = await findPayout(container, id, sellerId)
  const { rows } = await pg(container).raw(
    `select e.order_id, e.type, sum(e.amount) as amount, string_agg(e.note, '; ' order by e.created_at) as note, max(g.display_id) as display_id
     from payout_ledger_entry e
     left join payment_allocation pa on pa.order_id = e.order_id and pa.deleted_at is null
     left join order_group g on g.id = pa.order_group_id
     where e.payout_id = ? and e.type <> 'payout' and e.deleted_at is null
     group by e.order_id, e.type
     order by max(g.display_id) nulls last, e.order_id`,
    [p.id]
  )
  const lines = new Map<string, { label: string; amounts: Partial<Record<LedgerType, number>>; note: string }>()
  for (const r of rows) {
    const key = r.order_id ?? ""
    const line = lines.get(key) ?? { label: r.display_id ? groupNumber(r.display_id) : "No order", amounts: {}, note: "" }
    line.amounts[r.type as LedgerType] = paise(r.amount)
    if (r.note) line.note = r.note
    lines.set(key, line)
  }
  const all = [...lines.values()]
  const total = (t: LedgerType) => all.reduce((a, l) => a + (l.amounts[t] ?? 0), 0)
  const money = (n: number) => (n / 100).toFixed(2)
  const csvLine = (label: string, of: (t: LedgerType) => number, note: string) => [safeCell(label), ...COLUMNS.map(([t]) => money(of(t))), money(COLUMNS.reduce((a, [t]) => a + of(t), 0)), safeCell(note)].join(",")
  const csv = [
    ["Order", ...COLUMNS.map(([, l]) => l), "You get", "Note"].join(","),
    ...all.map((l) => csvLine(l.label, (t) => l.amounts[t] ?? 0, l.note)),
    csvLine("Total", total, `Payout of ${p.day} to the bank account ending ${p.bank_last4}, ${p.status}`),
  ].join("\r\n")
  return { filename: `payout-${p.day}.csv`, csv: `\ufeff${csv}\r\n` }
}
