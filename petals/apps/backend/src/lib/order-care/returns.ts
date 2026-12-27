import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { addDays } from "../shopper-orders"
import { reasonCase, refundTerms, type RefundRecord } from "../who-pays"
import { encrypt, last4 } from "../sensitive-data"
import type { PackageInfo } from "./package"
import { todayIst } from "./shopper-view"

/*
 * Returns (#183 screen, #45 flow; lifecycles §6, §7). A shopper returns one
 * or more items of a delivered package within its return window (order
 * terms `return_window_days` from `delivered_at`). Items whose product isn't
 * returnable (curation) or that are skin or hair care (hygiene: damage is
 * reported within 48 hours through Report a problem instead) can't be
 * returned. A reason per item; some reasons need photos. Eligible returns
 * are approved at once, except that a return blaming the item (damaged, wrong,
 * not like the photos) goes to the seller, who has 24 hours to answer (#127),
 * and one from a shopper whose return-abuse risk is medium or high goes to
 * team review (photos required).
 */

export const RETURN_RULES = {
  // Hygiene: not returnable once delivered (brand-configurable later).
  not_returnable_categories: ["skin-care", "hair-care"],
  max_photos: 3,
  // Design: "Add at least 2 photos: the whole item, and the problem up close."
  min_proof_photos: 2,
  // The seller answers within this time, or our team decides (#127).
  seller_reply_hours: 24,
  // The shopper can ask us once to look again at a rejection, for this many days.
  appeal_days: 7,
}

export const RETURN_REASONS = {
  too_small: "Too small",
  too_big: "Too big",
  doesnt_fit: "Doesn't fit",
  uncomfortable: "Uncomfortable to wear",
  damaged: "Arrived damaged or defective",
  different_from_photos: "Looks different from the photos",
  not_as_expected: "Finish or quality not as expected",
  wrong_item: "Wrong item sent",
  changed_mind: "I changed my mind",
} as const
export type ReturnReason = keyof typeof RETURN_REASONS
// Reasons that blame the item: they cost the seller money (#267), so they need proof and the seller can answer.
export const PHOTO_REASONS: ReturnReason[] = ["damaged", "different_from_photos", "not_as_expected", "wrong_item"]

export type ReturnStatus = "requested" | "approved" | "team_review" | "rejected" | "pickup_scheduled" | "picked_up" | "received" | "accepted" | "claim_raised" | "refunded" | "cancelled" | "closed"

/** What the shopper sees (lifecycles §6). */
export const RETURN_LABEL: Record<ReturnStatus, string> = {
  requested: "Return requested",
  approved: "Return approved",
  team_review: "We're reviewing your return",
  rejected: "Return not accepted",
  pickup_scheduled: "Pickup scheduled",
  picked_up: "Picked up",
  received: "Received by the seller",
  accepted: "Refund on the way",
  claim_raised: "Refund on the way",
  refunded: "Refunded",
  cancelled: "Return cancelled",
  closed: "Return closed",
}

/** Moves the team makes in admin (lifecycles §6). */
export const TEAM_MOVES: Partial<Record<ReturnStatus, ReturnStatus[]>> = {
  requested: ["approved", "team_review", "rejected"],
  team_review: ["approved", "rejected", "closed"],
  approved: ["pickup_scheduled", "cancelled"],
  pickup_scheduled: ["picked_up", "cancelled"],
  picked_up: ["received"],
  received: ["accepted", "claim_raised"],
  rejected: ["closed"],
}
/** The shopper can cancel until the courier picks it up. */
export const SHOPPER_CANCELLABLE: ReturnStatus[] = ["requested", "approved", "team_review", "pickup_scheduled"]
export const OPEN_RETURN: ReturnStatus[] = ["requested", "approved", "team_review", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised"]
/** These moves need a note (shown to the shopper for rejected). */
export const NOTE_REQUIRED: ReturnStatus[] = ["rejected", "claim_raised", "closed", "cancelled"]

/** The moves open to the team now. A rejection can be appealed once: after that, upholding it closes the return. */
export const teamMoves = (r: { status: ReturnStatus; appealed_at?: unknown }): ReturnStatus[] =>
  (TEAM_MOVES[r.status] ?? []).filter((to) => r.status !== "team_review" || to !== (r.appealed_at ? "rejected" : "closed"))

/** Who looks at a new return first (#127): nobody, the seller, or our team. */
export function firstReturnStatus(risk: "low" | "medium" | "high", reasons: string[], hasSeller: boolean): "approved" | "requested" | "team_review" {
  if (risk !== "low") return "team_review"
  if (!reasons.some((r) => PHOTO_REASONS.includes(r as ReturnReason))) return "approved"
  return hasSeller ? "requested" : "team_review"
}
export const replyBy = (from: Date) => new Date(from.getTime() + RETURN_RULES.seller_reply_hours * 3_600_000)

/** When the return was last rejected and whether the shopper can still ask us to look again. */
export function canAppeal(r: Pick<ReturnRow, "status" | "history" | "appealed_at">, now = new Date()) {
  if (r.status !== "rejected" || r.appealed_at) return false
  const at = (r.history ?? []).filter((h) => h.status === "rejected").at(-1)?.at
  return !!at && now.getTime() - new Date(at).getTime() <= RETURN_RULES.appeal_days * 86_400_000
}

// UPI IDs: handle@provider (NPCI VPA format).
export const UPI_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9]{1,63}$/

const lineId = z.string().regex(/^ordli_[A-Za-z0-9]{1,60}$/)
const photoId = z.string().regex(/^rpho_[A-Za-z0-9]{1,60}$/)

/** POST /store/v1/orders/:id/packages/:packageId/returns body. */
export const CreateReturn = z
  .object({
    items: z
      .array(
        z
          .object({
            line_item_id: lineId,
            quantity: z.number().int().min(1).max(100),
            reason: z.enum(Object.keys(RETURN_REASONS) as [ReturnReason]),
            note: z.string().trim().max(500).optional(),
            photo_ids: z.array(photoId).max(RETURN_RULES.max_photos).default([]),
          })
          .strict()
      )
      .min(1)
      .max(50),
    pickup: z.discriminatedUnion("type", [z.object({ type: z.literal("delivery") }).strict(), z.object({ type: z.literal("saved"), address_id: z.string().regex(/^cuaddr_[A-Za-z0-9]{1,60}$/) }).strict()]),
    upi_id: z.string().trim().max(320).optional(),
  })
  .strict()
export type CreateReturnInput = z.infer<typeof CreateReturn>

/** POST /admin/v1/returns/:id/status body. */
export const MoveReturn = z
  .object({ to: z.enum(["approved", "team_review", "rejected", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised", "cancelled", "closed"]), note: z.string().trim().max(500).optional() })
  .strict()
  .refine((v) => !NOTE_REQUIRED.includes(v.to) || !!v.note, { message: "Add a reason; the shopper sees it for a rejection.", path: ["note"] })

const plainNote = z.string().trim().min(10, "Write at least a few words.").max(500).refine((v) => !/[<>]/.test(v), "Use plain text: no < or > characters.")

/** POST /store/v1/returns/:id/appeal body (#127). */
export const AppealReturn = z.object({ note: plainNote }).strict()

/** POST /seller/v1/returns/:id/decision body (#127). A rejection needs a reason; the shopper sees it. */
export const SellerReturnDecision = z.discriminatedUnion("decision", [z.object({ decision: z.literal("approve") }).strict(), z.object({ decision: z.literal("reject"), note: plainNote }).strict()])
export type SellerReturnDecisionType = z.infer<typeof SellerReturnDecision>

/** GET /admin/v1/returns query. */
export const ListReturns = z
  .object({
    status: z.enum(["requested", "approved", "team_review", "rejected", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised", "refunded", "cancelled", "closed"]).optional(),
    risk: z.enum(["low", "medium", "high"]).optional(),
    order_id: z.string().regex(/^order_[A-Za-z0-9]{1,60}$/).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

/** POST /admin/v1/package-refunds/:id/paid body (COD payout to UPI done by ops). */
export const MarkPayoutPaid = z.object({ reference: z.string().trim().min(3).max(100) }).strict()

const round2 = (n: number) => Math.round(n * 100) / 100

/** What the shopper paid for `quantity` units of a line: its share of the discounted line total, never more than the line total. */
export function returnLineValue(line: { total: number; quantity: number }, quantity: number) {
  const total = Math.max(0, Number(line.total) || 0)
  if (!line.quantity || quantity <= 0 || !total) return 0
  return round2(Math.min(total, (total / line.quantity) * Math.min(quantity, line.quantity)))
}

/** The money due on a return: the sum of its item values, and whether every one is a finite number. */
export function returnDue(amounts: unknown[]) {
  const nums = amounts.map((a) => (a === null || a === undefined || a === "" ? Number.NaN : Number(a)))
  const finite = nums.every((n) => Number.isFinite(n) && n >= 0)
  return { finite, value: finite ? round2(nums.reduce((a, n) => a + n, 0)) : 0 }
}

/** An item is returnable when its product allows it and it isn't skin or hair care. */
export function itemReturnable(item: PackageInfo["items"][number]): { ok: boolean; why: "hygiene" | "not_returnable" | null } {
  if (item.categories.some((c) => RETURN_RULES.not_returnable_categories.includes(c))) return { ok: false, why: "hygiene" }
  if (item.returnable === false) return { ok: false, why: "not_returnable" }
  return { ok: true, why: null }
}

export type ReturnRow = {
  id: string
  order_id: string
  order_group_id: string
  customer_id: string | null
  medusa_return_id: string | null
  status: ReturnStatus
  refund_method: "original" | "upi"
  upi_encrypted: string | null
  upi_last4: string | null
  risk_level: "low" | "medium" | "high"
  risk_reasons: string[] | null
  decision_note: string | null
  seller_id?: string | null
  reply_by?: string | Date | null
  seller_decision?: "approved" | "rejected" | null
  seller_note?: string | null
  appealed_at?: string | Date | null
  history: { status: ReturnStatus; at: string; by: string }[] | null
  pickup_address: Record<string, unknown> | null
  items?: { id: string; line_item_id: string; quantity: number; reason: string; note: string | null; amount: unknown }[]
  created_at: string | Date
}

/** Units of each line already in a return that isn't cancelled, rejected or closed. */
export async function unitsInReturns(container: MedusaContainer, orderId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const rows = (await care.listReturnRequests({ order_id: orderId, status: { $nin: ["cancelled", "rejected", "closed"] } } as never, { relations: ["items"] })) as unknown as ReturnRow[]
  const used = new Map<string, number>()
  for (const r of rows) for (const i of r.items ?? []) used.set(i.line_item_id, (used.get(i.line_item_id) ?? 0) + Number(i.quantity))
  return { used, open: rows.filter((r) => OPEN_RETURN.includes(r.status)) }
}

export type ReturnOptions = {
  eligible: boolean
  why_not: string | null
  return_until: string | null
  photos_required: boolean
  refund_method: "original" | "upi"
  items: { id: string; title: string; quantity: number; returnable_quantity: number; returnable: boolean; why: "hygiene" | "not_returnable" | "already_returned" | null }[]
}

/** Whether (and what) the package can return now. */
export async function returnOptions(container: MedusaContainer, pkg: PackageInfo, risk: { level: "low" | "medium" | "high" }, now = new Date()): Promise<ReturnOptions> {
  const returnUntil = pkg.delivered_at && pkg.return_window_days > 0 ? addDays(pkg.delivered_at, pkg.return_window_days) : null
  const { used, open } = await unitsInReturns(container, pkg.order_id)
  const items = pkg.items.map((i) => {
    const r = itemReturnable(i)
    const left = Math.max(0, i.quantity - (used.get(i.id) ?? 0))
    return { id: i.id, title: i.title, quantity: i.quantity, returnable_quantity: r.ok ? left : 0, returnable: r.ok && left > 0, why: !r.ok ? r.why : left === 0 ? ("already_returned" as const) : null }
  })
  let whyNot: string | null = null
  if (!pkg.delivered_at || pkg.status === "cancelled") whyNot = "Returns open once the package is delivered."
  else if (!returnUntil) whyNot = "Items in this package can't be returned."
  else if (returnUntil < todayIst(now)) whyNot = "The return window for this package has closed."
  else if (open.length) whyNot = "You already have a return open for this package."
  else if (!items.some((i) => i.returnable)) whyNot = "Nothing in this package can be returned."
  return {
    eligible: !whyNot,
    why_not: whyNot,
    return_until: returnUntil,
    photos_required: risk.level !== "low",
    refund_method: pkg.cod ? "upi" : "original",
    items,
  }
}

/** Checks a return request against the options; returns the lines with their refund value. Throws a shopper-friendly 400. */
export function checkReturnRequest(pkg: PackageInfo, options: ReturnOptions, input: CreateReturnInput, photosRequiredForAll: boolean) {
  const bad = (m: string) => new MedusaError(MedusaError.Types.INVALID_DATA, m)
  if (!options.eligible) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, options.why_not ?? "This package can't be returned.")
  const seen = new Set<string>()
  const lines = input.items.map((it) => {
    if (seen.has(it.line_item_id)) throw bad("Each item can be listed once.")
    seen.add(it.line_item_id)
    const opt = options.items.find((o) => o.id === it.line_item_id)
    const line = pkg.items.find((i) => i.id === it.line_item_id)
    if (!opt || !line) throw bad("One of the items isn't in this package.")
    if (!opt.returnable) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, opt.why === "hygiene" ? `${line.title} can't be returned once delivered (hygiene). Report damage within 48 hours through Report a problem.` : `${line.title} can't be returned.`)
    if (it.quantity > opt.returnable_quantity) throw bad(`You can return up to ${opt.returnable_quantity} of ${line.title}.`)
    const needs = photosRequiredForAll || PHOTO_REASONS.includes(it.reason)
    if (needs && it.photo_ids.length < RETURN_RULES.min_proof_photos) throw bad(`Add at least ${RETURN_RULES.min_proof_photos} photos of ${line.title}: the whole item, and the problem up close.`)
    // The shopper paid this much for these units (tax and discounts included).
    const amount = returnLineValue(line, it.quantity)
    return { ...it, amount }
  })
  let upi: { encrypted: string; last4: string } | null = null
  if (options.refund_method === "upi") {
    const id = (input.upi_id ?? "").trim()
    if (!id) throw bad("Enter your UPI ID for the refund.")
    if (!UPI_ID.test(id)) throw bad("Enter a UPI ID like name@bank.")
    upi = { encrypted: encrypt(id.toLowerCase()), last4: last4(id.toLowerCase()) }
  }
  return { lines, upi }
}

/** The pickup address snapshot: the package's delivery address or one of the shopper's saved addresses. */
export async function pickupAddress(container: MedusaContainer, pkg: PackageInfo, customerId: string, pickup: CreateReturnInput["pickup"]) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const fields = ["first_name", "last_name", "address_1", "address_2", "city", "province", "postal_code", "phone"]
  let a: Record<string, unknown> | undefined
  if (pickup.type === "saved") {
    const { data } = await query.graph({ entity: "customer_address", fields: ["id", "customer_id", ...fields], filters: { id: pickup.address_id } })
    a = data[0] as Record<string, unknown> | undefined
    // Ownership: only the shopper's own saved address.
    if (!a || a.customer_id !== customerId) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose one of your saved addresses.")
  } else {
    const { data } = await query.graph({ entity: "order", fields: fields.map((f) => `shipping_address.${f}`), filters: { id: pkg.order_id } })
    a = (data[0] as { shipping_address?: Record<string, unknown> } | undefined)?.shipping_address
    if (!a) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a pickup address.")
  }
  return Object.fromEntries(fields.map((f) => [f, (a![f] as string | null | undefined) ?? null]))
}

export const historyEntry = (status: ReturnStatus, by: string) => ({ status, at: new Date().toISOString(), by })

const addressView = (a: Record<string, any> | null | undefined) =>
  a ? { name: [a.first_name, a.last_name].filter(Boolean).join(" "), address_1: a.address_1 ?? "", address_2: a.address_2 ?? null, city: a.city ?? "", province: a.province ?? "", postal_code: a.postal_code ?? "" } : null

/** GET /store/v1/orders/:id/packages/:packageId/return-options: everything the return screen needs (#183). */
export async function returnForm(container: MedusaContainer, pkg: PackageInfo, customerId: string, risk: { level: "low" | "medium" | "high" }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [options, { data: rows }, { data: customers }] = await Promise.all([
    returnOptions(container, pkg, risk),
    query.graph({
      entity: "order",
      fields: ["id", "seller.display_name", "items.id", "items.variant_title", "items.thumbnail", "shipping_address.first_name", "shipping_address.last_name", "shipping_address.address_1", "shipping_address.address_2", "shipping_address.city", "shipping_address.province", "shipping_address.postal_code"],
      filters: { id: pkg.order_id },
    }),
    query.graph({ entity: "customer", fields: ["id", "addresses.id", "addresses.address_name", "addresses.first_name", "addresses.last_name", "addresses.address_1", "addresses.address_2", "addresses.city", "addresses.province", "addresses.postal_code"], filters: { id: customerId } }),
  ])
  const o = rows[0] as Record<string, any> | undefined
  const extra = new Map(((o?.items ?? []) as Record<string, any>[]).map((i) => [i.id as string, i]))
  return {
    ...options,
    seller_name: (o?.seller?.display_name as string | undefined) ?? null,
    items: options.items.map((i) => ({ ...i, variant: (extra.get(i.id)?.variant_title as string | null) ?? null, thumbnail: (extra.get(i.id)?.thumbnail as string | null) ?? null })),
    reasons: Object.entries(RETURN_REASONS).map(([code, label]) => ({ code, label, photos_required: PHOTO_REASONS.includes(code as ReturnReason), refund_case: reasonCase(code) })),
    // What comes off the refund in each case, from the rules this order was sold under (#267).
    refund_terms: refundTerms(pkg.money, { online: !pkg.cod }),
    min_photos: RETURN_RULES.min_proof_photos,
    max_photos: RETURN_RULES.max_photos,
    pickup: {
      delivery: addressView(o?.shipping_address),
      saved: ((customers[0] as Record<string, any> | undefined)?.addresses ?? []).filter(Boolean).map((a: Record<string, any>) => ({ id: a.id as string, label: (a.address_name as string | null) ?? null, ...addressView(a)! })),
    },
  }
}

/** The refund's sum for the shopper: what they paid and what came off. */
export function refundBreakdown(stored: unknown) {
  if (!stored) return null
  const { items, delivery, return_courier, gateway } = stored as RefundRecord
  return { items, delivery, return_courier, gateway }
}

/** The shopper's view of a return on the order detail. */
export function shopperReturnView(r: ReturnRow, refund: { status: string; amount: unknown; method: string; upi_last4: string | null; refunded_at?: unknown; breakdown?: unknown } | null) {
  return {
    id: r.id,
    status: r.status,
    label: RETURN_LABEL[r.status],
    // Why it was rejected; while we check a seller's rejection, what the seller said.
    note: r.status === "rejected" || (r.status === "closed" && r.appealed_at) ? r.decision_note : r.status === "team_review" && r.seller_decision === "rejected" && !r.appealed_at ? r.seller_note ?? null : null,
    seller_rejected: r.status === "team_review" && r.seller_decision === "rejected" && !r.appealed_at,
    can_appeal: canAppeal(r),
    can_cancel: SHOPPER_CANCELLABLE.includes(r.status),
    refund_method: r.refund_method,
    upi_last4: r.upi_last4,
    items: (r.items ?? []).map((i) => ({ line_item_id: i.line_item_id, quantity: Number(i.quantity), reason: RETURN_REASONS[i.reason as ReturnReason] ?? i.reason })),
    refund: refund ? { status: refund.status, amount: Number(refund.amount), method: refund.method, refunded_at: refund.refunded_at ? new Date(refund.refunded_at as string).toISOString() : null, breakdown: refundBreakdown(refund.breakdown) } : null,
  }
}
