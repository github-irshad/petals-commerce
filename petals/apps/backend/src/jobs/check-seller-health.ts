import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { checkSellerHealth } from "../lib/seller-health"

/** Every morning (#129): each seller's performance numbers, and the warnings, restrictions and pauses they lead to. */
export default async function checkSellerHealthJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const r = await checkSellerHealth(container)
    logger.info(`Seller health: ${r.sellers} checked, ${r.started} step(s) started, ${r.ended} ended, ${r.failed} failed.`)
  } catch (e) {
    logger.error(`Seller health check failed: ${(e as Error).message}`)
  }
}

export const config = {
  name: "check-seller-health",
  // 05:30 IST every day
  schedule: "0 0 * * *",
}
