import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { escalateUnansweredReturns } from "../lib/order-care/return-moves"

/** Every 5 minutes (#127): returns their seller didn't answer within 24 hours go to our team. */
export default async function escalateUnansweredReturnsJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const { escalated, failed } = await escalateUnansweredReturns(container)
    if (escalated || failed) logger.warn(`Returns not answered in time: ${escalated} sent to team review, ${failed} failed.`)
  } catch (e) {
    logger.error(`Escalating unanswered returns failed: ${(e as Error).message}`)
  }
}

export const config = { name: "escalate-unanswered-returns", schedule: "*/5 * * * *" }
