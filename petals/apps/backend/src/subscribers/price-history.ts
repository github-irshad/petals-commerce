import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { PRICE_EVENTS } from "../lib/audit/context"
import { recordPriceHistory } from "../lib/price-history"

/** Writes a new price down as soon as it is on the shop (#280): a price or a sale changed, or a product went live or came off. */
export default async function priceHistoryOnChange({ container }: SubscriberArgs<unknown>) {
  await recordPriceHistory(container)
}

export const config: SubscriberConfig = {
  event: [...PRICE_EVENTS, "pricing.price-list.updated", "pricing.price-list.deleted", "product.created", "product.updated", "product.deleted"],
}
