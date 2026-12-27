import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { issueFeeInvoices } from "../lib/fee-invoices/issue"

/** Every night at 3:30 AM India time (#123): last month's fee invoices on the 1st, and any earlier month that was missed. */
export default async function issueFeeInvoicesJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { issued, failed } = await issueFeeInvoices(container)
  if (issued) logger.info(`Fee invoices: ${issued} document(s) issued.`)
  if (failed) logger.error(`Fee invoices: ${failed} couldn't be issued. They are tried again tomorrow.`)
}

export const config = { name: "issue-fee-invoices", schedule: "0 22 * * *" }
