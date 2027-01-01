import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, cancelOrderFulfillmentWorkflow, createOrderFulfillmentWorkflow, releaseLockStep } from "@medusajs/medusa/core-flows"
import { loadPackage } from "../lib/order-care/package"
import { loadShipment } from "../lib/shipping/package-shipment"
import { chargeableWeight, rulesForOrder, type SellerPackOrderType } from "../lib/shipping/packing"
import { PACKAGE_TRACKING_MODULE } from "../modules/package-tracking"
import type PackageTrackingModuleService from "../modules/package-tracking/service"
import { cancelPackageLockKeyStep } from "./cancel-package"

export type PackPackageInput = { order_id: string; seller_id: string; seller_user_id: string; box: SellerPackOrderType }

const recordPackingStep = createStep("record-package-packing", async (input: PackPackageInput, { container }) => {
  const no = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
  const pkg = await loadPackage(container as MedusaContainer, input.order_id)
  // Ownership: someone else's package is "not found".
  if (!pkg || pkg.seller_id !== input.seller_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  if (pkg.status === "placed") throw no("Accept this order first.")
  if (pkg.status === "cancelled") throw no("This order was cancelled. Don't pack it.")
  if (pkg.status !== "accepted" && pkg.status !== "packed") throw no("This order has already moved on.")
  const booked = await loadShipment(container as MedusaContainer, pkg.order_id)
  if (booked && !booked.booking_cancelled_at) throw no("A courier is already booked for this box. Ask our team to cancel it before you change anything.")
  const { box } = input
  // The seller's own courier would be holding cash that belongs to the shopper's order, so COD goes with ours.
  if (box.method === "self_ship" && pkg.cod) throw no("Cash on delivery orders ship with our courier, which collects the cash.")
  const rules = await rulesForOrder(container as MedusaContainer, pkg.order_id)
  const chargeable_g = chargeableWeight(box, rules.volumetric_divisor)
  if (box.method === "platform" && chargeable_g > rules.max_package_g) {
    throw no(`This box counts as ${(chargeable_g / 1000).toFixed(1)} kg and our courier takes up to ${rules.max_package_g / 1000} kg. Check the size and weight.`)
  }

  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [row] = await svc.listPackagePackings({ order_id: pkg.order_id }, { take: 1 })
  // Packing it is what makes Medusa's fulfilment; correcting the box later doesn't make another.
  let fulfillmentId: string | null = null
  if (pkg.status === "accepted") {
    const { result } = await createOrderFulfillmentWorkflow(container).run({
      input: { order_id: pkg.order_id, items: pkg.items.map((i) => ({ id: i.id, quantity: i.quantity })), no_notification: true },
    })
    fulfillmentId = result.id
  }
  const data = {
    order_id: pkg.order_id,
    seller_id: input.seller_id,
    method: box.method,
    weight_g: box.weight,
    length_cm: box.length,
    width_cm: box.width,
    height_cm: box.height,
    chargeable_g,
    packed_at: pkg.status === "packed" && row ? row.packed_at : new Date(),
    packed_by: input.seller_user_id,
  }
  try {
    if (row) await svc.updatePackagePackings({ id: row.id, ...data })
    else await svc.createPackagePackings(data)
  } catch (e) {
    // Never packed in Medusa without its box recorded (this step's compensation doesn't run when it throws).
    if (fulfillmentId) await cancelOrderFulfillmentWorkflow(container).run({ input: { order_id: pkg.order_id, fulfillment_id: fulfillmentId, no_notification: true } })
    throw e
  }
  return new StepResponse({ order_id: pkg.order_id, chargeable_g })
})

/**
 * The seller packs an accepted order (#115, lifecycles §2 accepted → ready
 * to ship), or corrects the box or who ships it while it is still with them.
 * Under the bag's lock, the one cancelling and shipping take. Nothing after
 * the packing step can fail, so it undoes only its own work.
 */
export const packPackageWorkflow = createWorkflow("pack-package", (input: PackPackageInput) => {
  const lockInput = transform({ input }, ({ input }) => ({ order_id: input.order_id, by: "seller" as const, actor_id: input.seller_user_id, reason: "" }))
  const cartId = cancelPackageLockKeyStep(lockInput)
  acquireLockStep({ key: cartId, timeout: 30, ttl: 120 })
  const done = recordPackingStep(input)
  releaseLockStep({ key: cartId })
  return new WorkflowResponse(done)
})
