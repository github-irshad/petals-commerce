import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { visibleProductsWhere } from "../store-listing"
import { indexNow } from "./indexnow"

/**
 * Tells search engines which product pages changed (board #59), so new
 * products are found in hours, not weeks. The sitemap stays the full list;
 * a missed notice costs nothing. Services sit behind SearchNotifier (ADR-003).
 */
export type SearchNotifier = {
  name: string
  /** `origin` like https://selectedbymike.in; every url starts with it. Throws when not accepted. */
  submit(origin: string, urls: string[]): Promise<void>
}

/** Most addresses told in one run; the sitemap covers the rest. */
export const MAX_URLS = 1000

/** The services that are set up: none unless their key is in the environment. */
export const searchNotifiers = (): SearchNotifier[] => [indexNow(process.env.INDEXNOW_KEY)].filter((n): n is SearchNotifier => n !== null)

/** The shop's address from STOREFRONT_URL (https://host/in), or null when it isn't a public https address. */
export function shopAddress(raw = process.env.STOREFRONT_URL) {
  try {
    const url = new URL(raw ?? "")
    if (url.protocol !== "https:") return null
    return { origin: url.origin, base: `${url.origin}${url.pathname.replace(/\/$/, "")}`, host: url.hostname.replace(/^www\./, "") }
  } catch {
    return null
  }
}

/**
 * Pages of products changed since `since` that a shopper can see now. Drafts,
 * paused sellers and other brands' products are never named to anyone.
 * Empty unless the shop runs on a brand's own domain, so staging sends nothing.
 */
export async function changedProductPages(container: MedusaContainer, since: Date, address = shopAddress()): Promise<string[]> {
  if (!address) return []
  const { data: channels } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "sales_channel", fields: ["id", "brand_config.domain"] })
  const ids = channels.filter((c) => (c as { brand_config?: { domain?: string | null } | null }).brand_config?.domain === address.host).map((c) => c.id)
  if (!ids.length) return []
  const { where, bind } = await visibleProductsWhere(container, ids)
  const { rows } = await container
    .resolve(ContainerRegistrationKeys.PG_CONNECTION)
    .raw(`select p.handle from product p where ${where.join(" and ")} and p.updated_at >= ? order by p.updated_at desc, p.id limit ?`, [...bind, since, MAX_URLS])
  return rows.map((r: { handle: string }) => `${address.base}/products/${encodeURIComponent(r.handle)}`)
}

/** Sends the changed pages to every service that is set up. One failing never stops another. */
export async function notifySearchEngines(container: MedusaContainer, since: Date, notifiers = searchNotifiers()) {
  const address = shopAddress()
  if (!notifiers.length || !address) return 0
  const urls = await changedProductPages(container, since, address)
  if (!urls.length) return 0
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  for (const notifier of notifiers) {
    try {
      await notifier.submit(address.origin, urls)
      logger.info(`Search notice: told ${notifier.name} about ${urls.length} product page(s).`)
    } catch (e) {
      logger.warn(`Search notice: ${notifier.name} didn't accept ${urls.length} page(s): ${e instanceof Error ? e.message : "unknown error"}`)
    }
  }
  return urls.length
}
