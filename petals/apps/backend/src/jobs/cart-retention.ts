import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CART_RETENTION, deleteAbandonedCarts } from "../lib/cart-retention"

/**
 * Daily (#80): deletes abandoned bags and their addresses (guests after 30
 * days, accounts after 90; rules in lib/cart-retention.ts). Runs on the
 * worker. Logs counts only, never bag ids, emails or addresses.
 */
export default async function cartRetention(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const r = await deleteAbandonedCarts(container)
  logger.info(
    `Cart retention: checked ${r.checked}, deleted ${r.deleted} (${r.addresses_deleted} addresses, ${r.orphan_addresses_deleted} left-over addresses); kept ${r.kept_order} with orders, ${r.kept_payment} being paid, ${r.kept_paid} with a payment, ${r.kept_recent} still recent, ${r.kept_locked} busy.`
  )
  // A bag with a payment but no order needs the payment checks (#42, #208), never a guess here.
  if (r.kept_paid) logger.warn(`Cart retention: ${r.kept_paid} abandoned bag(s) have a recorded payment and were kept for the payment checks.`)
  if (r.hit_cap) logger.error(`Cart retention: reached the limit of ${CART_RETENTION.max_deletions} deletions in one run; more abandoned bags are waiting.`)
}

export const config = {
  name: "cart-retention",
  // 02:15 IST every day
  schedule: "45 20 * * *",
}
