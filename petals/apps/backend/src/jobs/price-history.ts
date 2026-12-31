import type { MedusaContainer } from "@medusajs/framework/types"
import { recordPriceHistory } from "../lib/price-history"

/** Every 5 minutes (#280): sales that start or end by date send no event, and an event can get lost. */
export default async function priceHistory(container: MedusaContainer) {
  await recordPriceHistory(container)
}

export const config = {
  name: "price-history",
  schedule: "*/5 * * * *",
}
