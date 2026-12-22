import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { refundPaymentsWithoutOrder } from "../lib/payment-orphans"
import { razorpayPaymentSource } from "../modules/payment-razorpay/orphans"

/**
 * Every 15 minutes (#208): captured payments from the last 3 days, at least
 * 30 minutes old, that have no order and aren't any open bag's current
 * payment are refunded in full, once. See src/lib/payment-orphans.ts. Runs
 * on the worker; does nothing without Razorpay keys.
 */
export default async function refundPaymentsWithoutOrderJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  for (const source of [razorpayPaymentSource()]) {
    if (!source) continue
    try {
      const { refunded, failed } = await refundPaymentsWithoutOrder(container, source)
      if (refunded || failed) logger.warn(`Payments without an order (${source.provider}): ${refunded} refunded, ${failed} failed.`)
    } catch (e) {
      logger.error(`Payments without an order (${source.provider}): check failed: ${(e as Error).message}`)
    }
  }
}

export const config = { name: "refund-payments-without-order", schedule: "*/15 * * * *" }
