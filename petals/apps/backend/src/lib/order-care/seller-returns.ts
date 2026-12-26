import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { groupNumber } from "../order-group/number"
import { RETURN_REASONS, type ReturnReason, type ReturnRow, type ReturnStatus } from "./returns"

/*
 * Returns as the seller sees them (#127, design canvas "Return review").
 * Every read filters by the signed-in seller. The shopper stays unnamed: no
 * address, phone, UPI ID or refund account, only counts and the risk level.
 */

export const SELLER_RETURN_TABS = ["to_review", "in_progress", "closed"] as const
export type SellerReturnTab = (typeof SELLER_RETURN_TABS)[number]
const TAB_STATUSES: Record<SellerReturnTab, ReturnStatus[]> = {
  to_review: ["requested"],
  in_progress: ["team_review", "approved", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised"],
  closed: ["rejected", "refunded", "cancelled", "closed"],
}

export const SellerReturnsQuery = z
  .object({ tab: z.enum(SELLER_RETURN_TABS).default("to_review"), limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).default(0) })
  .strict()
export type SellerReturnsQueryType = z.infer<typeof SellerReturnsQuery>

const LABEL: Record<ReturnStatus, string> = {
  requested: "Waiting for your answer",
  team_review: "With our team",
  approved: "Approved",
  pickup_scheduled: "Pickup scheduled",
  picked_up: "On its way to you",
  received: "Back with you",
  accepted: "Refund on the way",
  claim_raised: "Claim raised",
  refunded: "Refunded",
  rejected: "Rejected",
  cancelled: "Cancelled by the shopper",
  closed: "Closed",
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const careOf = (container: MedusaContainer) => container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService

export async function sellerReturnCounts(container: MedusaContainer, sellerId: string): Promise<Record<SellerReturnTab, number>> {
  const counts = { to_review: 0, in_progress: 0, closed: 0 }
  if (!sellerId) return counts
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(`select status, count(*)::int as n from package_return where seller_id = ? and deleted_at is null group by status`, [sellerId])
  for (const r of rows as { status: ReturnStatus; n: number }[]) {
    const tab = SELLER_RETURN_TABS.find((t) => TAB_STATUSES[t].includes(r.status))
    if (tab) counts[tab] += r.n
  }
  return counts
}

/** The returns with their items' names and order number, in two queries however many there are. */
async function cards(container: MedusaContainer, rows: ReturnRow[]) {
  if (!rows.length) return []
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [{ data: lines }, allocations] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order_line_item",
      fields: ["id", "title", "product_title", "variant_title", "variant_sku", "thumbnail"],
      filters: { id: rows.flatMap((r) => (r.items ?? []).map((i) => i.line_item_id)) },
    }),
    groups.listPaymentAllocations({ order_id: rows.map((r) => r.order_id) }, { relations: ["order_group"] }),
  ])
  const lineOf = new Map((lines as Record<string, any>[]).map((l) => [l.id as string, l]))
  const numberOf = new Map(allocations.map((a) => [a.order_id, groupNumber(a.order_group.display_id)]))
  return rows.map((r) => ({
    id: r.id,
    order_id: r.order_id,
    order_number: numberOf.get(r.order_id) ?? "",
    status: r.status,
    label: LABEL[r.status],
    requested_at: iso(r.created_at),
    reply_by: r.status === "requested" ? iso(r.reply_by) : null,
    items: (r.items ?? []).map((i) => {
      const l = lineOf.get(i.line_item_id)
      return {
        id: i.id,
        title: (l?.product_title ?? l?.title ?? "Item") as string,
        variant: (l?.variant_title as string | null | undefined) ?? null,
        sku: (l?.variant_sku as string | null | undefined) ?? null,
        thumbnail: (l?.thumbnail as string | null | undefined) ?? null,
        quantity: Number(i.quantity),
        reason: RETURN_REASONS[i.reason as ReturnReason] ?? i.reason,
      }
    }),
  }))
}

/** GET /seller/v1/returns: one tab of the seller's returns; those to answer first by time left, the rest newest first. */
export async function listSellerReturns(container: MedusaContainer, sellerId: string, { tab, limit, offset }: SellerReturnsQueryType) {
  const [counts, rows] = await Promise.all([
    sellerReturnCounts(container, sellerId),
    careOf(container).listReturnRequests({ seller_id: sellerId, status: TAB_STATUSES[tab] } as never, {
      relations: ["items"],
      order: tab === "to_review" ? { reply_by: "ASC", id: "ASC" } : { created_at: "DESC", id: "DESC" },
      take: limit,
      skip: offset,
    }) as unknown as Promise<ReturnRow[]>,
  ])
  return { returns: await cards(container, rows), count: counts[tab], counts, limit, offset }
}

/** The seller's own return; a 404 for anyone else's, so ids reveal nothing. */
async function own(container: MedusaContainer, sellerId: string, id: string): Promise<ReturnRow> {
  const [row] = sellerId && /^rreq_[A-Za-z0-9]{1,60}$/.test(id) ? ((await careOf(container).listReturnRequests({ id, seller_id: sellerId }, { relations: ["items"], take: 1 })) as unknown as ReturnRow[]) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  return row
}

/** GET /seller/v1/returns/:id: what the shopper said and showed, their history in counts, and whether the seller can still answer. */
export async function sellerReturnDetail(container: MedusaContainer, sellerId: string, id: string, now = new Date()) {
  const row = await own(container, sellerId, id)
  const care = careOf(container)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const customer = row.customer_id
  const [[card], photos, history] = await Promise.all([
    cards(container, [row]),
    care.listReturnPhotos({ return_request_id: row.id }, { select: ["id", "return_item_id"] }),
    customer
      ? Promise.all([
          container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "customer", fields: ["id", "created_at"], filters: { id: customer } }),
          groups.listAndCountOrderGroups({ customer_id: customer }, { select: ["id"], take: 1 }),
          care.listAndCountReturnRequests({ customer_id: customer, status: { $ne: "cancelled" }, id: { $ne: row.id } } as never, { select: ["id"], take: 1 }),
        ])
      : null,
  ])
  const since = (history?.[0].data[0] as { created_at?: string } | undefined)?.created_at
  return {
    ...card,
    items: card.items.map((i) => ({ ...i, note: row.items?.find((x) => x.id === i.id)?.note ?? null, photo_ids: photos.filter((p) => p.return_item_id === i.id).map((p) => p.id) })),
    can_decide: row.status === "requested" && (!row.reply_by || new Date(row.reply_by) > now),
    seller_decision: row.seller_decision ?? null,
    seller_note: row.seller_note ?? null,
    // Our team's words on the outcome, as the shopper reads them.
    team_note: row.status === "rejected" || row.status === "closed" ? row.decision_note : null,
    customer: { since: iso(since)?.slice(0, 7) ?? null, orders: history?.[1][1] ?? 0, other_returns: history?.[2][1] ?? 0, risk: row.risk_level },
  }
}

/** The storage key of a photo on one of the seller's own returns. */
export async function sellerReturnPhotoKey(container: MedusaContainer, sellerId: string, id: string, photoId: string): Promise<string> {
  const row = await own(container, sellerId, id)
  const [p] = /^rpho_[A-Za-z0-9]{1,60}$/.test(photoId) ? await careOf(container).listReturnPhotos({ id: photoId, return_request_id: row.id }, { take: 1 }) : []
  if (!p) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Photo not found.")
  return p.file_key
}
