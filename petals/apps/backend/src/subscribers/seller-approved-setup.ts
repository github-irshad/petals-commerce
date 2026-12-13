import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ensureSellerStockLocation } from "../lib/seller-stock-location"

/**
 * When a seller is approved, give them a stock location at their pickup
 * address (board #28), so stock can be set from Seller Centre or the admin.
 */
export default async function sellerApprovedSetup({ event, container }: SubscriberArgs<{ seller_id: string; status: string }>) {
  if (event.data.status !== "approved") return
  try {
    await ensureSellerStockLocation(container, event.data.seller_id)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`seller-approved-setup: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "seller.application_decided" }
