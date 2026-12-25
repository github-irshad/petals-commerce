import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { retryPackageRefunds } from "../lib/order-care/refunds"

/**
 * Every 15 minutes (#44, #45): package refunds that failed (fewer than 5
 * attempts) or whose run died are sent again with the same idempotency key,
 * so money never moves twice. After 5 failures a person refunds it (admin
 * Package refunds). Runs on the worker.
 */
export default async function retryPackageRefundsJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { refunded, failed } = await retryPackageRefunds(container)
    if (refunded || failed) logger.warn(`Package refunds retried: ${refunded} refunded, ${failed} failed.`)
  } catch (e) {
    logger.error(`Package refund retry failed: ${(e as Error).message}`)
  }
}

export const config = { name: "retry-package-refunds", schedule: "*/15 * * * *" }
