import type { MedusaContainer } from "@medusajs/framework/types"
import { notifySearchEngines } from "../lib/search-notice"

/** Every 30 minutes (#59): product pages changed since the last run, with 5 minutes' overlap. Off without INDEXNOW_KEY. */
export default async function searchNotice(container: MedusaContainer) {
  await notifySearchEngines(container, new Date(Date.now() - 35 * 60 * 1000))
}

export const config = {
  name: "search-notice",
  schedule: "*/30 * * * *",
}
