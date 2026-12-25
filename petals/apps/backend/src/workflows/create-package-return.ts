import { randomUUID } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  beginReturnOrderWorkflow,
  cancelReturnRequestWorkflow,
  cancelReturnWorkflow,
  confirmReturnRequestWorkflow,
  emitEventStep,
  releaseLockStep,
  requestItemReturnWorkflow,
} from "@medusajs/medusa/core-flows"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { loadPackage } from "../lib/order-care/package"
import { checkReturnRequest, historyEntry, pickupAddress, returnOptions, type CreateReturnInput, type ReturnStatus } from "../lib/order-care/returns"
import { returnRisk } from "../lib/order-care/risk"
import { RETURN_STATUS_CHANGED } from "../lib/order-care/return-moves"

/*
 * A shopper's return request (#45, lifecycles §6), under the bag's lock:
 * 1. fresh checks (owner, delivered, window, returnable items, quantities,
 *    photos theirs and unused, reasons needing photos, UPI ID for COD) and
 *    the return-abuse risk;
 * 2. our return_request with its items, photos attached;
 * 3. Medusa's return for the seller order (begin, items, confirm), so
 *    Medusa's return status, events and the "return requested" email work.
 * Low risk: approved at once. Medium or high: team review (photos were
 * required on every item). Any failure undoes the earlier steps.
 */

type Input = { order_id: string; customer_id: string; input: CreateReturnInput }

type Plan = {
  order_id: string
  group_id: string
  seller_id: string | null
  customer_id: string
  location_id: string | null
  status: ReturnStatus
  risk: { level: "low" | "medium" | "high"; reasons: string[] }
  pickup: Record<string, unknown>
  refund_method: "original" | "upi"
  upi: { encrypted: string; last4: string } | null
  lines: { line_item_id: string; quantity: number; reason: string; note?: string; photo_ids: string[]; amount: number }[]
}

const returnLockKeyStep = createStep("return-lock-key", async (input: Input, { container }) => {
  const pkg = await loadPackage(container as MedusaContainer, input.order_id)
  if (!pkg || pkg.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  return new StepResponse(pkg.cart_id)
})

const returnPlanStep = createStep("return-plan", async (input: Input, { container }) => {
  const c = container as MedusaContainer
  const pkg = await loadPackage(c, input.order_id)
  if (!pkg || pkg.customer_id !== input.customer_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const risk = await returnRisk(c, input.customer_id)
  const options = await returnOptions(c, pkg, risk)
  const { lines, upi } = checkReturnRequest(pkg, options, input.input, risk.level !== "low")
  // Photos: the shopper's own, not used on another return.
  const ids = lines.flatMap((l) => l.photo_ids)
  if (new Set(ids).size !== ids.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Each photo can be added once.")
  if (ids.length) {
    const care = c.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const photos = await care.listReturnPhotos({ id: ids }, { select: ["id", "customer_id", "return_item_id"] })
    if (photos.length !== ids.length || photos.some((p) => p.customer_id !== input.customer_id || p.return_item_id)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "One of the photos couldn't be found. Please add it again.")
  }
  const pickup = await pickupAddress(c, pkg, input.customer_id, input.input.pickup)
  const plan: Plan = {
    order_id: pkg.order_id,
    group_id: pkg.group_id,
    seller_id: pkg.seller_id,
    customer_id: input.customer_id,
    location_id: pkg.fulfillments.find((f) => f.location_id)?.location_id ?? null,
    status: risk.level === "low" ? "approved" : "team_review",
    risk: { level: risk.level, reasons: risk.reasons },
    pickup,
    refund_method: options.refund_method,
    upi,
    lines,
  }
  return new StepResponse(plan)
})

const returnRecordStep = createStep(
  "return-record",
  async (plan: Plan, { container }) => {
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const history = [historyEntry("requested", "shopper"), ...(plan.status === "approved" ? [historyEntry("approved", "rule")] : [historyEntry("team_review", "rule")])]
    const row = await care.createReturnRequests({
      order_id: plan.order_id,
      order_group_id: plan.group_id,
      customer_id: plan.customer_id,
      seller_id: plan.seller_id,
      status: plan.status,
      pickup_address: plan.pickup,
      refund_method: plan.refund_method,
      upi_encrypted: plan.upi?.encrypted ?? null,
      upi_last4: plan.upi?.last4 ?? null,
      risk_level: plan.risk.level,
      risk_reasons: plan.risk.reasons as never,
      history: history as never,
      items: plan.lines.map((l) => ({ line_item_id: l.line_item_id, quantity: l.quantity, reason: l.reason, note: l.note ?? null, amount: l.amount })) as never,
    })
    const items = await care.listReturnItems({ return_request_id: row.id }, { select: ["id", "line_item_id"] })
    const itemOf = new Map(items.map((i) => [i.line_item_id, i.id]))
    const photoUpdates = plan.lines.flatMap((l) => l.photo_ids.map((id) => ({ id, return_item_id: itemOf.get(l.line_item_id)!, return_request_id: row.id })))
    if (photoUpdates.length) await care.updateReturnPhotos(photoUpdates)
    return new StepResponse(row.id as string, { id: row.id as string, photo_ids: photoUpdates.map((p) => p.id) })
  },
  async (done, { container }) => {
    if (!done) return
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    if (done.photo_ids.length) await care.updateReturnPhotos(done.photo_ids.map((id) => ({ id, return_item_id: null, return_request_id: null })))
    await care.deleteReturnRequests([done.id])
  }
)

const returnMedusaStep = createStep(
  "return-medusa",
  async ({ plan, return_request_id }: { plan: Plan; return_request_id: string }, { container }) => {
    const { result: change } = await beginReturnOrderWorkflow(container).run({ input: { order_id: plan.order_id, ...(plan.location_id ? { location_id: plan.location_id } : {}), created_by: plan.customer_id } })
    const returnId = (change as { return_id?: string }).return_id as string
    try {
      await requestItemReturnWorkflow(container).run({ input: { return_id: returnId, items: plan.lines.map((l) => ({ id: l.line_item_id, quantity: l.quantity, description: l.reason })) } })
      await confirmReturnRequestWorkflow(container).run({ input: { return_id: returnId, confirmed_by: plan.customer_id } })
    } catch (e) {
      await cancelReturnRequestWorkflow(container).run({ input: { return_id: returnId } }).catch(() => undefined)
      throw e
    }
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    await care.updateReturnRequests({ id: return_request_id, medusa_return_id: returnId })
    return new StepResponse(returnId, returnId)
  },
  async (returnId, { container }) => {
    if (returnId) await cancelReturnWorkflow(container).run({ input: { return_id: returnId, no_notification: true } }).catch(() => undefined)
  }
)

export const createPackageReturnWorkflow = createWorkflow("create-package-return", (input: Input) => {
  const cartId = returnLockKeyStep(input)
  acquireLockStep({ key: cartId, timeout: 30, ttl: 120 })
  const plan = returnPlanStep(input)
  const returnRequestId = returnRecordStep(plan)
  const medusa = transform({ plan, returnRequestId }, ({ plan, returnRequestId }) => ({ plan, return_request_id: returnRequestId }))
  returnMedusaStep(medusa)
  releaseLockStep({ key: cartId })
  // The shopper's "return requested" message listens (#92).
  const event = transform({ plan, returnRequestId }, ({ plan, returnRequestId }) => ({ eventName: RETURN_STATUS_CHANGED, data: { return_id: returnRequestId, order_id: plan.order_id, status: plan.status } }))
  emitEventStep(event)
  const out = transform({ plan, returnRequestId }, ({ plan, returnRequestId }) => ({ id: returnRequestId, status: plan.status }))
  return new WorkflowResponse(out)
})

/** Private storage key for a return photo. */
export const returnPhotoKey = (customerId: string) => `returns/${customerId}/${randomUUID()}.webp.enc`
