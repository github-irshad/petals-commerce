import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { lookbackDays } from "../lib/payment-lookback"
import { checkOrphanRefunds, refundPaymentsWithoutOrder } from "../lib/payment-orphans"
import { refundSources } from "../lib/refund-sources"
import { razorpayPaymentSource } from "../modules/payment-razorpay/orphans"

/**
 * Every 15 minutes (#208), at other minutes than the jobs that also ask
 * Razorpay (EC-298): recently captured payments, at least
 * 30 minutes old, that have no order and aren't any open bag's current
 * payment are refunded in full, once. Refunds still on the way are asked about
 * now and then (EC-297). See src/lib/payment-orphans.ts. Runs on the worker;
 * does nothing without Razorpay keys.
 */
export default async function refundPaymentsWithoutOrderJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  // Most runs look back 6 hours, one an hour 3 days and one a day 10 days (EC-298).
  const days = lookbackDays(new Date(), 15, 0.25)
  for (const source of [razorpayPaymentSource()]) {
    if (!source) continue
    try {
      // Refunds sent earlier first: one that failed at the provider shows as an unrefunded payment again.
      const statuses = refundSources().find((s) => s.provider === source.provider)
      const earlier = statuses ? await checkOrphanRefunds(container, source, statuses) : { refunded: 0, failed: 0, sent: 0 }
      const { refunded, failed, sent = 0 } = await refundPaymentsWithoutOrder(container, source, { lookbackDays: days })
      const n = { refunded: refunded + earlier.refunded, sent: sent + earlier.sent, failed: failed + earlier.failed }
      if (n.refunded || n.sent || n.failed) logger.warn(`Payments without an order (${source.provider}): ${n.refunded} refunded, ${n.sent} on the way, ${n.failed} failed.`)
    } catch (e) {
      logger.error(`Payments without an order (${source.provider}): check failed: ${(e as Error).message}`)
    }
  }
}

export const config = { name: "refund-payments-without-order", schedule: "2,17,32,47 * * * *" }
