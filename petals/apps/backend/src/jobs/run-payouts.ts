import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { runPayouts } from "../lib/payouts/run"

/** Every night at 2:30 AM India time (#121): orders past their return window go on the sellers' ledgers, and each seller who is owed money gets one payout. Records only: our team pays. */
export default async function runPayoutsJob(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const r = await runPayouts(container)
  if (r.settled || r.payouts || r.held) logger.info(`Payout run: ${r.settled} order(s) settled, ${r.payouts} payout(s) made, ${r.held} seller(s) on hold.`)
  if (r.failed) logger.error(`Payout run: ${r.failed} order(s) couldn't be settled. They are tried again tomorrow.`)
}

export const config = { name: "run-payouts", schedule: "0 21 * * *" }
