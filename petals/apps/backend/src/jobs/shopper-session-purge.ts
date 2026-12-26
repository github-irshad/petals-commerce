import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"

/** Daily (#206): forgets shoppers' devices whose sign-in has run out. */
export default async function shopperSessionPurge(container: MedusaContainer) {
  const removed = await (container.resolve(SHOPPER_AUTH_MODULE) as ShopperAuthModuleService).purgeExpiredSessions()
  if (removed) container.resolve(ContainerRegistrationKeys.LOGGER).info(`Shopper sessions: removed ${removed} that had run out.`)
}

export const config = {
  name: "shopper-session-purge",
  // 01:30 IST every day
  schedule: "0 20 * * *",
}
