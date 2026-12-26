import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { catchUpRefunds, syncAllPrices } from "../lib/audit/record"

/** Daily (#49): price changes and refunds whose event never arrived still reach the audit trail. */
export default async function auditCatchUp(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const prices = await syncAllPrices(container)
  const refunds = await catchUpRefunds(container)
  if (prices || refunds) logger.warn(`Audit trail: added ${prices} price change(s) and ${refunds} refund(s) that had no event.`)
}

export const config = {
  name: "audit-catch-up",
  // 02:00 IST every day
  schedule: "30 20 * * *",
}
