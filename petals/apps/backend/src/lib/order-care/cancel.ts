import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { loadPackage, type PackageInfo } from "./package"
import { planOnlineRefund, refundableLeft } from "./refunds"

/*
 * Package cancellation (#44, lifecycles §4):
 * - placed or accepted by the seller (#113): the shopper cancels instantly;
 *   the seller can say they can't fulfil it;
 * - placed and not accepted in time: the system cancels it (#113);
 * - packed (ready to ship, not picked up): the shopper can only ask; the
 *   team approves in admin if the courier hasn't picked it up;
 * - shipped or later: no cancel (refuse delivery or return after delivery).
 * The team can cancel a placed or packed package in admin. A cancelled
 * package is refunded its full share of the payment (online) or needs no
 * refund (COD, nothing paid yet).
 */

export const SHOPPER_CANCEL_REASONS = {
  changed_mind: "Changed my mind",
  ordered_by_mistake: "Ordered by mistake",
  found_cheaper: "Found it cheaper elsewhere",
  delivery_too_late: "Delivery date is too late",
  wrong_size_or_colour: "Chose the wrong size or colour",
  other: "Something else",
} as const
export const ADMIN_CANCEL_REASONS = {
  seller_cannot_fulfil: "Seller can't fulfil",
  shopper_asked: "Shopper asked us",
  suspected_fraud: "Suspected fraud",
  other: "Something else",
} as const
/** Why a seller can't fulfil an order (#113). The shopper sees these words, so none blames them. */
export const SELLER_CANCEL_REASONS = {
  out_of_stock: "Out of stock",
  damaged_stock: "The item is damaged",
  cannot_ship_in_time: "Can't ship in time",
  listing_error: "Mistake in the listing",
  other: "Something else",
} as const
/** The system's own reason: the accept window ran out (#113). */
export const NOT_ACCEPTED = "not_accepted"
export const CANCEL_REASON_LABEL: Record<string, string> = {
  ...SHOPPER_CANCEL_REASONS,
  ...ADMIN_CANCEL_REASONS,
  ...SELLER_CANCEL_REASONS,
  [NOT_ACCEPTED]: "The seller didn't accept it in time",
}

const note = z.string().trim().max(300).optional()
const otherNeedsNote = (v: { reason: string; note?: string }) => v.reason !== "other" || !!v.note
const NOTE_MESSAGE = { message: "Tell us a little more.", path: ["note"] }

/** POST /store/v1/orders/:id/packages/:packageId/cancel body. */
export const ShopperCancelPackage = z
  .object({ reason: z.enum(Object.keys(SHOPPER_CANCEL_REASONS) as [keyof typeof SHOPPER_CANCEL_REASONS]), note })
  .strict()
  .refine(otherNeedsNote, NOTE_MESSAGE)
/** POST /admin/v1/packages/:id/cancel body. */
export const AdminCancelPackage = z
  .object({ reason: z.enum(Object.keys(ADMIN_CANCEL_REASONS) as [keyof typeof ADMIN_CANCEL_REASONS]), note })
  .strict()
  .refine(otherNeedsNote, NOTE_MESSAGE)
/** POST /seller/v1/orders/:id/decline body. The note is for our team; the shopper never sees it. */
export const SellerDeclineOrder = z
  .object({ reason: z.enum(Object.keys(SELLER_CANCEL_REASONS) as [keyof typeof SELLER_CANCEL_REASONS]), note })
  .strict()
  .refine(otherNeedsNote, NOTE_MESSAGE)
/** POST /admin/v1/package-cancellations/:id body. */
export const DecideCancellation = z
  .object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(300).optional() })
  .strict()
  .refine((v) => v.decision === "approve" || !!v.note, { message: "Say why the cancellation is refused; the shopper sees it.", path: ["note"] })
/** GET /admin/v1/package-cancellations query. */
export const ListCancellations = z
  .object({
    status: z.enum(["requested", "cancelled", "rejected"]).optional(),
    order_id: z.string().regex(/^order_[A-Za-z0-9]{1,60}$/).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type CancelOption = "instant" | "request" | "requested" | "none"

/** What the shopper can do for a package now. */
export function shopperCancelOption(status: string, openRequest: boolean): CancelOption {
  if (openRequest) return "requested"
  if (status === "placed" || status === "accepted") return "instant"
  if (status === "packed") return "request"
  return "none"
}

/** The stage a package can be cancelled at (team or approved request), else why not. */
function cancelStage(pkg: PackageInfo): "placed" | "packed" {
  if (pkg.status === "cancelled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package is already cancelled.")
  if (pkg.status === "placed" || pkg.status === "accepted") return "placed"
  // Packed but not picked up: every live fulfilment is unshipped.
  if (pkg.status === "packed" && pkg.fulfillments.every((f) => !f.shipped_at)) return "packed"
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package has shipped, so it can't be cancelled. You can refuse the delivery or return it after it arrives.")
}

export type CancelInput = {
  order_id: string
  by: "shopper" | "admin" | "seller" | "system"
  actor_id: string | null
  /** Required when `by` is "seller": the package must be theirs. */
  seller_id?: string
  reason: string
  note?: string | null
  /** Approving a shopper's request (admin). */
  request_id?: string
}

export type CancelPlan = {
  order_id: string
  group_id: string
  cart_id: string
  customer_id: string | null
  seller_id: string | null
  stage: "placed" | "packed"
  item_ids: string[]
  fulfillment_ids: string[]
  own_uncaptured_payment_ids: string[]
  refund: { payment_id: string | null; amount: number; currency_code: string } | null
  input: CancelInput
}

/** Reads the package fresh (under the bag lock) and decides what cancelling it does. */
export async function planCancellation(container: MedusaContainer, input: CancelInput): Promise<CancelPlan> {
  const pkg = await loadPackage(container, input.order_id)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  // Ownership again under the lock: someone else's package is "not found".
  if (input.by === "seller" && (!input.seller_id || pkg.seller_id !== input.seller_id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const open = (await care.listPackageCancellations({ order_id: pkg.order_id, status: ["requested", "cancelled"] }, { take: 2 })) as unknown as { id: string; status: string }[]
  if (open.some((c) => c.status === "cancelled")) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package is already cancelled.")
  const request = open.find((c) => c.status === "requested")
  if (input.request_id ? request?.id !== input.request_id : !!request && input.by === "shopper") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, input.request_id ? "This request has already been decided." : "You've already asked to cancel this package.")
  }
  const stage = cancelStage(pkg)
  // Shoppers cancel only placed packages themselves; a packed one needs the team (lifecycles §4).
  if (input.by === "shopper" && stage !== "placed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package is packed. Ask us to cancel it instead.")
  if (input.by === "seller" && stage !== "placed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is already packed. Contact seller support to cancel it.")
  // The seller may have accepted, or our team moved it on, just before the job got here.
  if (input.by === "system" && (pkg.status !== "placed" || !pkg.accept_by || new Date(pkg.accept_by) > new Date())) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order is no longer waiting to be accepted.")
  }
  const left = await refundableLeft(container, pkg)
  return {
    order_id: pkg.order_id,
    group_id: pkg.group_id,
    cart_id: pkg.cart_id,
    customer_id: pkg.customer_id,
    seller_id: pkg.seller_id,
    stage,
    item_ids: pkg.items.map((i) => i.id),
    fulfillment_ids: pkg.fulfillments.filter((f) => !f.shipped_at).map((f) => f.id),
    own_uncaptured_payment_ids: pkg.own_uncaptured_payment_ids,
    // Full refund of the package's share (lifecycles §4), less anything already refunded for it.
    refund: planOnlineRefund(pkg, left, left),
    input: { ...input, request_id: request?.id ?? input.request_id },
  }
}

/** A shopper's request to cancel a packed package (lifecycles §4): the team decides. */
export async function requestCancellation(container: MedusaContainer, input: { order_id: string; customer_id: string; reason: string; note?: string | null }) {
  const pkg = await loadPackage(container, input.order_id)
  if (!pkg || pkg.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const open = (await care.listPackageCancellations({ order_id: pkg.order_id, status: ["requested", "cancelled"] }, { take: 1 })) as unknown as { status: string }[]
  if (open.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, open[0].status === "cancelled" ? "This package is already cancelled." : "You've already asked to cancel this package.")
  if (cancelStage(pkg) !== "packed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package can be cancelled straight away.")
  try {
    return await care.createPackageCancellations({
      order_id: pkg.order_id,
      order_group_id: pkg.group_id,
      customer_id: pkg.customer_id,
      seller_id: pkg.seller_id,
      status: "requested",
      stage: "packed",
      reason: input.reason,
      note: input.note ?? null,
      requested_by: "shopper",
      actor_id: input.customer_id,
    })
  } catch {
    // The partial unique index: a second tab asked at the same moment.
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You've already asked to cancel this package.")
  }
}

/** The team refuses a shopper's request (e.g. it was picked up). */
export async function rejectCancellation(container: MedusaContainer, id: string, userId: string, decisionNote: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = (await care.listPackageCancellations({ id }, { take: 1 })) as unknown as { id: string; status: string }[]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cancellation request not found.")
  if (row.status !== "requested") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This request has already been decided.")
  return care.updatePackageCancellations({ id, status: "rejected", decided_by: userId, decided_at: new Date(), decision_note: decisionNote })
}
