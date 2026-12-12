import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { PRODUCT_APPROVAL_MODULE } from "../modules/product-approval"
import type ProductApprovalModuleService from "../modules/product-approval/service"
import { priceSnapshot } from "../lib/listing"

/**
 * Gives every existing product a listing (board #104): published products
 * become live (with today's prices as the approved prices), the rest drafts.
 * Safe to run again: products that already have a listing are skipped.
 */
export default async function productListingsBackfill({ container }: ExecArgs) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let offset = 0
  let created = 0
  for (;;) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "status", "listing.id", "variants.id", "variants.prices.amount", "variants.prices.currency_code"],
      pagination: { skip: offset, take: 100 },
    })
    if (!data.length) break
    offset += data.length
    const missing = data.filter((p) => !(p as { listing?: unknown }).listing)
    if (!missing.length) continue
    const listings = await approval.createListings(
      missing.map((p) =>
        p.status === "published"
          ? { status: "live" as const, approved_price_snapshot: priceSnapshot(p.variants as never) }
          : { status: "draft" as const }
      )
    )
    await link.create(
      missing.map((p, i) => ({
        [Modules.PRODUCT]: { product_id: p.id },
        [PRODUCT_APPROVAL_MODULE]: { listing_id: listings[i].id },
      }))
    )
    created += listings.length
  }
  logger.info(`product-listings-backfill: ${created} listings created`)
}
