import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { issueMissingInvoices } from "../lib/invoicing/issue"

/** Every 15 minutes: shipped packages still without a GST invoice get one (#90 safety net). */
export default async function issueMissingInvoicesJob(container: MedusaContainer) {
  const { issued, failed } = await issueMissingInvoices(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (issued) logger.warn(`Invoices: issued ${issued} the shipping event missed.`)
  if (failed) logger.error(`Invoices: ${failed} shipped package(s) still without an invoice (seller GSTIN missing?). See admin order page.`)
}

export const config = { name: "issue-missing-invoices", schedule: "*/15 * * * *" }
