import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, emitEventStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import { loadPackage } from "../lib/order-care/package"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { cancelPackageLockKeyStep } from "./cancel-package"

export type AcceptPackageInput = { order_id: string; seller_id: string; seller_user_id: string }

/** Emitted once when a seller accepts (data: order_id, seller_id). */
export const PACKAGE_ACCEPTED = "sbm.package.accepted"

const recordPackageAcceptanceStep = createStep(
  "record-package-acceptance",
  async (input: AcceptPackageInput, { container }) => {
    const pkg = await loadPackage(container as MedusaContainer, input.order_id)
    // Ownership: someone else's package is "not found".
    if (!pkg || pkg.seller_id !== input.seller_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
    // A double tap or a second tab: already accepted, nothing to do.
    if (pkg.status === "accepted") return new StepResponse({ created: false }, null)
    if (pkg.status === "cancelled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order was cancelled, so it can't be accepted.")
    if (pkg.status !== "placed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order has already moved on.")
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const row = await care.createPackageAcceptances({ order_id: input.order_id, seller_id: input.seller_id, accepted_at: new Date(), accepted_by: input.seller_user_id })
    return new StepResponse({ created: true }, row.id)
  },
  async (id, { container }) => {
    if (id) await (container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService).deletePackageAcceptances([id])
  }
)

/**
 * The seller accepts a new order (#113, lifecycles §2 placed → accepted).
 * Under the bag's lock, the one cancelling takes, so an order is never both
 * accepted and cancelled. A late accept is fine until the order is cancelled.
 */
export const acceptPackageWorkflow = createWorkflow("accept-package", (input: AcceptPackageInput) => {
  const lockInput = transform({ input }, ({ input }) => ({ order_id: input.order_id, by: "seller" as const, actor_id: input.seller_user_id, reason: "" }))
  const cartId = cancelPackageLockKeyStep(lockInput)
  acquireLockStep({ key: cartId, timeout: 30, ttl: 120 })
  const done = recordPackageAcceptanceStep(input)
  releaseLockStep({ key: cartId })
  when({ done }, ({ done }) => done.created).then(() => {
    const data = transform({ input }, ({ input }) => ({ order_id: input.order_id, seller_id: input.seller_id }))
    emitEventStep({ eventName: PACKAGE_ACCEPTED, data })
  })
  return new WorkflowResponse(done)
})
