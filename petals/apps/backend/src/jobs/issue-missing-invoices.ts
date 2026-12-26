import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { creditMissedCancellations, issueMissingInvoices } from "../lib/invoicing/issue"

/** Every 15 minutes: shipped packages still without a GST invoice get one, and invoices of cancelled packages are credited (#90, #115 safety net). */
export default async function issueMissingInvoicesJob(container: MedusaContainer) {
  const { issued, failed } = await issueMissingInvoices(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  if (issued) logger.warn(`Invoices: issued ${issued} the shipping event missed.`)
  if (failed) logger.error(`Invoices: ${failed} shipped package(s) still without an invoice (seller GSTIN missing?). See admin order page.`)
  const credits = await creditMissedCancellations(container)
  if (credits.credited) logger.warn(`Invoices: credited ${credits.credited} cancelled package(s) the cancellation missed.`)
  if (credits.failed) logger.error(`Invoices: ${credits.failed} cancelled package(s) still without a credit note.`)
}

export const config = { name: "issue-missing-invoices", schedule: "*/15 * * * *" }
