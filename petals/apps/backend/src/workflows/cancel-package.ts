import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  cancelOrderFulfillmentWorkflow,
  cancelOrdersStep,
  cancelPaymentStep,
  deleteReservationsByLineItemsStep,
  emitEventStep,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"
import { planCancellation, type CancelInput, type CancelPlan } from "../lib/order-care/cancel"
import { creditCancelledPackage } from "../lib/invoicing/issue"
import { issuePackageRefund } from "../lib/order-care/refunds"

/*
 * Cancel one package (seller order), #44, lifecycles §4. Under the bag's
 * lock (the one the order split takes, ADR-007), from a fresh read:
 * 1. record the cancellation and its refund (one row each, unique per
 *    package, so it can't happen twice);
 * 2. cancel unshipped fulfilments (team cancelling a packed package);
 * 3. release the stock holds, cancel the package's own uncaptured COD
 *    payment, cancel the Medusa order (order.canceled: email #46);
 * 4. then credit its GST invoice, if one was printed for the box (#115; the
 *    issue-missing-invoices job retries), and ask for the refund. A refund failure doesn't undo the
 *    cancellation: the refund row is marked failed and retried by the
 *    retry-package-refunds job (then needs a person, admin Package refunds).
 * Any failure in 1–3 runs the compensations in reverse, so a package is
 * never left half-cancelled. Cancelled fulfilments are not re-created (the
 * package simply shows as placed again and the seller packs it again).
 */

export const cancelPackageLockKeyStep = createStep("cancel-package-lock-key", async (input: CancelInput, { container }) => {
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [allocation] = await groups.listPaymentAllocations({ order_id: input.order_id }, { relations: ["order_group"] })
  if (!allocation?.order_group) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  return new StepResponse(allocation.order_group.cart_id as string)
})

const cancelPackagePlanStep = createStep("cancel-package-plan", async (input: CancelInput, { container }) => {
  return new StepResponse(await planCancellation(container as MedusaContainer, input))
})

type Recorded = { cancellation_id: string; created: boolean; refund_id: string | null }

const cancelPackageRecordStep = createStep(
  "cancel-package-record",
  async (plan: CancelPlan, { container }) => {
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const now = new Date()
    let cancellationId: string
    let created = false
    const by = plan.input.by === "admin" ? plan.input.actor_id : null
    if (plan.input.request_id) {
      await care.updatePackageCancellations({ id: plan.input.request_id, status: "cancelled", decided_by: by, decided_at: now })
      cancellationId = plan.input.request_id
    } else {
      try {
        const row = await care.createPackageCancellations({
          order_id: plan.order_id,
          order_group_id: plan.group_id,
          customer_id: plan.customer_id,
          seller_id: plan.seller_id,
          status: "cancelled",
          stage: plan.stage,
          reason: plan.input.reason,
          note: plan.input.note ?? null,
          requested_by: plan.input.by,
          actor_id: plan.input.actor_id,
          decided_by: by,
          decided_at: now,
        })
        cancellationId = row.id
        created = true
      } catch {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package is already cancelled.")
      }
    }
    let refundId: string | null = null
    if (plan.refund) {
      const refund = await care.createPackageRefunds({
        order_id: plan.order_id,
        order_group_id: plan.group_id,
        customer_id: plan.customer_id,
        kind: "cancellation",
        source_id: cancellationId,
        method: "original",
        amount: plan.refund.amount,
        currency_code: plan.refund.currency_code,
        payment_id: plan.refund.payment_id,
        status: "pending",
      })
      refundId = refund.id
    }
    return new StepResponse({ cancellation_id: cancellationId, created, refund_id: refundId } as Recorded, { ...({ cancellation_id: cancellationId, created, refund_id: refundId } as Recorded), request_id: plan.input.request_id ?? null })
  },
  async (done, { container }) => {
    if (!done) return
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    if (done.refund_id) await care.deletePackageRefunds([done.refund_id])
    if (done.created) await care.deletePackageCancellations([done.cancellation_id])
    else if (done.request_id) await care.updatePackageCancellations({ id: done.request_id, status: "requested", decided_by: null, decided_at: null })
  }
)

const cancelPackageFulfilmentsStep = createStep("cancel-package-fulfilments", async (plan: CancelPlan, { container }) => {
  for (const id of plan.fulfillment_ids) {
    await cancelOrderFulfillmentWorkflow(container).run({ input: { order_id: plan.order_id, fulfillment_id: id, no_notification: true } })
  }
  return new StepResponse(plan.fulfillment_ids.length)
})

const cancelPackageRefundStep = createStep("cancel-package-refund", async (recorded: Recorded, { container }) => {
  if (!recorded.refund_id) return new StepResponse(null)
  // Never undoes the cancellation: anything left unrefunded is picked up by the retry job.
  try {
    const row = await issuePackageRefund(container as MedusaContainer, recorded.refund_id)
    return new StepResponse(row ? { id: row.id, status: row.status, amount: Number(row.amount) } : null)
  } catch {
    return new StepResponse({ id: recorded.refund_id, status: "pending", amount: 0 })
  }
})

const cancelPackageCreditStep = createStep("cancel-package-credit", async (input: { order_id: string; cancellation_id: string }, { container }) => {
  // Never undoes the cancellation: the job credits anything missed.
  try {
    const note = await creditCancelledPackage(container as MedusaContainer, input.order_id, input.cancellation_id)
    return new StepResponse(note?.id ?? null)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Cancelled ${input.order_id}: credit note not issued yet (${(e as Error).message}).`)
    return new StepResponse(null)
  }
})

export const cancelPackageWorkflow = createWorkflow("cancel-package", (input: CancelInput) => {
  const cartId = cancelPackageLockKeyStep(input)
  acquireLockStep({ key: cartId, timeout: 30, ttl: 120 })
  const plan = cancelPackagePlanStep(input)
  const recorded = cancelPackageRecordStep(plan)
  cancelPackageFulfilmentsStep(plan)
  const itemIds = transform({ plan }, ({ plan }) => plan.item_ids)
  deleteReservationsByLineItemsStep(itemIds)
  const paymentIds = transform({ plan }, ({ plan }) => ({ paymentIds: plan.own_uncaptured_payment_ids }))
  cancelPaymentStep(paymentIds)
  const orderIds = transform({ plan }, ({ plan }) => ({ orderIds: [plan.order_id] }))
  cancelOrdersStep(orderIds)
  const event = transform({ plan }, ({ plan }) => ({ id: plan.order_id }))
  emitEventStep({ eventName: "order.canceled", data: event })
  releaseLockStep({ key: cartId })
  const credit = transform({ plan, recorded }, ({ plan, recorded }) => ({ order_id: plan.order_id, cancellation_id: recorded.cancellation_id }))
  cancelPackageCreditStep(credit)
  const refund = cancelPackageRefundStep(recorded)
  const out = transform({ plan, recorded, refund }, ({ plan, recorded, refund }) => ({ order_id: plan.order_id, cancellation_id: recorded.cancellation_id, refund }))
  return new WorkflowResponse(out)
})
