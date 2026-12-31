import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { reconcileRazorpayCarts } from "../lib/payment-reconcile"

/**
 * Every 5 minutes (#42): bags paid through Razorpay that have no order after
 * 15 quiet minutes get their order placed, or their money refunded if the
 * order can't be placed. See src/lib/payment-reconcile.ts. Runs on the worker.
 */
export default async function reconcilePayments(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  // The run at the start of the hour looks back 3 days, the others 2 hours (EC-298).
  const whole = new Date().getMinutes() < 5
  try {
    const { placed, refunded } = await reconcileRazorpayCarts(container, whole ? {} : { paymentHours: 2 })
    if (placed || refunded) logger.warn(`Payment check: ${placed} order(s) placed, ${refunded} payment(s) refunded.`)
  } catch (e) {
    logger.error(`Payment check failed, the next run tries again: ${(e as Error).message}`)
  }
}

export const config = { name: "reconcile-razorpay-payments", schedule: "*/5 * * * *" }
