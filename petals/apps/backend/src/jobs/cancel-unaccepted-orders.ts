import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { cancelUnacceptedOrders } from "../lib/seller-orders"

/**
 * Every 5 minutes (#113): orders past their accept time are cancelled and
 * refunded. Orders placed before accept times existed have none and are
 * never touched. A refund that fails is retried by retry-package-refunds.
 */
export default async function cancelUnacceptedOrdersJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { cancelled, failed } = await cancelUnacceptedOrders(container)
    if (cancelled || failed) logger.warn(`Orders not accepted in time: ${cancelled} cancelled, ${failed} failed.`)
  } catch (e) {
    logger.error(`Cancelling unaccepted orders failed: ${(e as Error).message}`)
  }
}

export const config = { name: "cancel-unaccepted-orders", schedule: "*/5 * * * *" }
