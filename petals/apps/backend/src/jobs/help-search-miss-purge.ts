import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HELP_MODULE } from "../modules/help"
import type HelpModuleService from "../modules/help/service"

/**
 * Daily (#184): deletes help searches that found nothing once they are no
 * longer useful: anything not searched for 180 days, and terms searched
 * fewer than 3 times not seen for 30 days. Shopper searches come from
 * anonymous visitors, so they are kept no longer than needed.
 */
export default async function helpSearchMissPurge(container: MedusaContainer) {
  const help: HelpModuleService = container.resolve(HELP_MODULE)
  const removed = await help.purgeMisses()
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Help search misses: removed ${removed} old search(es).`)
}

export const config = {
  name: "help-search-miss-purge",
  // 01:00 IST every day
  schedule: "30 19 * * *",
}
