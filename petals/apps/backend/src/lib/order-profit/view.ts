import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"
import { loadSettlements } from "../payouts/load"
import { indiaDay, pg } from "../payouts/run"
import { addProfits, orderProfit, type OrderProfit } from "./profit"

/*
 * The profit list for our team (#203). Worked out when it is opened, so it
 * always shows today's outcomes. That is why a period can hold at most
 * MAX_ORDERS; past that, store each order's figures once it is final.
 */

export const MAX_ORDERS = 2000
const BATCH = 200
const DAY_MS = 86_400_000

const day = z
  .string()
  .regex(/^20\d{2}-\d{2}-\d{2}$/, "Choose a date, like 2026-12-27.")
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), "This date doesn't exist.")

/** GET /admin/v1/order-profit query. Dates are days in India, both included. */
export const AdminOrderProfitQuery = z
  .object({
    from: day.optional(),
    to: day.optional(),
    seller_id: z.string().regex(/^sel_[A-Za-z0-9]{1,60}$/).optional(),
    /** With its sub-categories. */
    category_id: z.string().regex(/^pcat_[A-Za-z0-9]{1,60}$/).optional(),
    /** Only orders that lost money after running costs. */
    loss: z.enum(["true", "false"]).optional(),
    /** One row per package, or per checkout with all its packages. */
    by: z.enum(["package", "checkout"]).default("package"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AdminOrderProfitQueryType = z.infer<typeof AdminOrderProfitQuery>

const ORDERS = `
  select t.order_id from order_terms t
  where t.deleted_at is null and t.seller_id is not null
    and t.placed_at >= ?::date::timestamp at time zone 'Asia/Kolkata'
    and t.placed_at < (?::date + 1)::timestamp at time zone 'Asia/Kolkata'
    and (?::text is null or t.seller_id = ?)
    and (?::text is null or exists (
      select 1 from order_item oi
      join order_line_item li on li.id = oi.item_id
      join product_category_product pcp on pcp.product_id = li.product_id
      join product_category pc on pc.id = pcp.product_category_id and pc.deleted_at is null
      where oi.order_id = t.order_id and oi.deleted_at is null and ? = any(string_to_array(pc.mpath, '.'))))
  order by t.placed_at desc, t.order_id desc
  limit ${MAX_ORDERS + 1}`

type Row = OrderProfit & {
  /** The package's order, or the checkout. */
  id: string
  number: string
  order_group_id: string
  placed_at: string
  sellers: { id: string; name: string | null }[]
  packages: number
  /** False until nothing can change it any more: paid out to the seller, or due to be. */
  final: boolean
}

export async function listOrderProfit(container: MedusaContainer, q: AdminOrderProfitQueryType, now = new Date()) {
  const to = q.to ?? indiaDay(now)
  const from = q.from ?? new Date(Date.parse(to) - 29 * DAY_MS).toISOString().slice(0, 10)
  if (from > to) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The first day must be before the last one.")
  const [seller, category] = [q.seller_id ?? null, q.category_id ?? null]
  const { rows: found } = await pg(container).raw(ORDERS, [from, to, seller, seller, category, category])
  if (found.length > MAX_ORDERS) throw new MedusaError(MedusaError.Types.INVALID_DATA, `There are more than ${MAX_ORDERS.toLocaleString("en-IN")} orders in this period. Choose a shorter one.`)
  const ids = found.map((r) => r.order_id as string)

  const { rows: paidLater } = await pg(container).raw("select order_id, amount from refusal_charge where status = 'paid' and order_id = any(?) and deleted_at is null", [ids])
  const recovered = new Map(paidLater.map((r) => [r.order_id as string, Number(r.amount)]))
  const { rows: adjusted } = await pg(container).raw("select order_id, sum(amount) as amount from payout_ledger_entry where type = 'adjustment' and order_id = any(?) and deleted_at is null group by order_id", [ids])
  const adjustments = new Map(adjusted.map((r) => [r.order_id as string, Number(r.amount)]))
  const packages: Row[] = []
  for (let i = 0; i < ids.length; i += BATCH) {
    for (const c of await loadSettlements(container, ids.slice(i, i + BATCH))) {
      packages.push({
        id: c.order_id,
        number: c.number,
        order_group_id: c.order_group_id,
        placed_at: c.placed_at.toISOString(),
        sellers: [{ id: c.seller_id, name: null }],
        packages: 1,
        final: !!c.due_at && c.due_at <= now,
        ...orderProfit(c, adjustments.get(c.order_id), recovered.get(c.order_id)),
      })
    }
  }
  const all = (q.by === "checkout" ? byCheckout(packages) : packages).sort((a, b) => b.placed_at.localeCompare(a.placed_at) || b.id.localeCompare(a.id))
  const rows = q.loss === "true" ? all.filter((r) => r.net < 0) : all
  const page = rows.slice(q.offset, q.offset + q.limit)
  const sellerIds = [...new Set(page.flatMap((r) => r.sellers.map((s) => s.id)))]
  const sellers = await (container.resolve(SELLER_MODULE) as SellerModuleService).listSellers({ id: sellerIds }, { select: ["id", "display_name"], take: sellerIds.length + 1 })
  const names = new Map(sellers.map((s) => [s.id, s.display_name]))
  return {
    orders: page.map((r) => ({ ...r, sellers: r.sellers.map((s) => ({ id: s.id, name: names.get(s.id) ?? null })) })),
    count: rows.length,
    limit: q.limit,
    offset: q.offset,
    from,
    to,
    totals: { ...addProfits(rows), orders: rows.length, losses: rows.filter((r) => r.net < 0).length, not_final: rows.filter((r) => !r.final).length },
  }
}

function byCheckout(packages: Row[]): Row[] {
  const groups = new Map<string, Row[]>()
  for (const p of packages) groups.set(p.order_group_id, [...(groups.get(p.order_group_id) ?? []), p])
  return [...groups].map(([id, own]) => ({
    ...own[0],
    ...addProfits(own),
    id,
    sellers: [...new Map(own.flatMap((p) => p.sellers).map((s) => [s.id, s])).values()],
    packages: own.length,
    final: own.every((p) => p.final),
  }))
}
