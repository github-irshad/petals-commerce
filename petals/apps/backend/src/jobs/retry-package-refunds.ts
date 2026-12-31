import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { retryPackageRefunds } from "../lib/order-care/refunds"
import { checkOpenRefunds } from "../lib/order-care/refund-settle"
import { settleRefusals } from "../lib/order-care/refusals"
import { refundMissedUndelivered } from "../lib/order-care/undelivered"

/**
 * Every 15 minutes (#44, #45), at other minutes than the jobs that also ask
 * Razorpay (EC-298): package refunds that failed (fewer than 5
 * attempts) or whose run died are sent again with the same idempotency key
 * (a new one only when the provider failed the last refund), so money never
 * moves twice. After 5 failures a person refunds it (admin
 * Package refunds). Paid packages that came back or got lost and whose refund
 * was missed (#268) are refunded too. Refused cash on delivery packages that
 * were missed are recorded, and sellers get their share of the ones the
 * shopper has paid (#271). Runs on the worker.
 */
export default async function retryPackageRefundsJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    // In case Razorpay's message was lost: refunds it accepted and has since paid or failed (EC-297).
    const settled = await checkOpenRefunds(container)
    if (settled.refunded || settled.failed) logger.warn(`Package refunds checked with the provider: ${settled.refunded} paid, ${settled.failed} failed.`)
    const { refunded, failed } = await retryPackageRefunds(container)
    const missed = await refundMissedUndelivered(container)
    if (missed) logger.warn(`Undelivered packages refunded late: ${missed}.`)
    if (refunded || failed) logger.warn(`Package refunds retried: ${refunded} refunded, ${failed} failed.`)
  } catch (e) {
    logger.error(`Package refund retry failed: ${(e as Error).message}`)
  }
  try {
    const { recorded, credited } = await settleRefusals(container)
    if (recorded || credited) logger.info(`Refused cash on delivery: ${recorded} recorded late, ${credited} paid back to sellers.`)
  } catch (e) {
    logger.error(`Refused cash on delivery settlement failed: ${(e as Error).message}`)
  }
}

export const config = { name: "retry-package-refunds", schedule: "8,23,38,53 * * * *" }
