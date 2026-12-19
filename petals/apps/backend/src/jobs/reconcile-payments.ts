import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { reconcileRazorpayCarts } from "../lib/payment-reconcile"

/**
 * Every 5 minutes (#42): bags paid through Razorpay that have no order after
 * 15 quiet minutes get their order placed, or their money refunded if the
 * order can't be placed. See src/lib/payment-reconcile.ts. Runs on the worker.
 */
export default async function reconcilePayments(container: MedusaContainer) {
  const { placed, refunded } = await reconcileRazorpayCarts(container)
  if (placed || refunded) container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Payment check: ${placed} order(s) placed, ${refunded} payment(s) refunded.`)
}

export const config = { name: "reconcile-razorpay-payments", schedule: "*/5 * * * *" }
