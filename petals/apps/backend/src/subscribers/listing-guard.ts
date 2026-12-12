import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { PRODUCT_APPROVAL_MODULE } from "../modules/product-approval"
import type ProductApprovalModuleService from "../modules/product-approval/service"
import { PRODUCT_STATUS, priceChangedTooMuch, priceSnapshot, type ListingStatus } from "../lib/listing"
import { moveListingWorkflow } from "../workflows/product-listing"

/**
 * Keeps products in line with their listing (board #104):
 * - A live product whose price moves more than 30% from the approved price
 *   goes back to review (pending, hidden from the store).
 * - The listing decides the product status. A status changed some other way
 *   (e.g. "Publish" in the Medusa admin) is put back: products go live only
 *   through the review queue.
 */
export default async function listingGuard({ event, container }: SubscriberArgs<{ id: string | string[] }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const ids = ([] as string[]).concat(event.data.id ?? [])
  if (!ids.length) return

  const productIds =
    event.name === "product-variant.updated"
      ? (
          await query.graph({ entity: "product_variant", fields: ["product_id"], filters: { id: ids } })
        ).data.map((v) => v.product_id as string)
      : ids

  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "status", "listing.*", "variants.id", "variants.prices.amount", "variants.prices.currency_code"],
    filters: { id: [...new Set(productIds)] },
  })
  const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)

  for (const p of products) {
    const listing = p.listing as { id: string; status: ListingStatus; approved_price_snapshot: never } | null
    if (!listing) continue
    try {
      if (listing.status === "live") {
        const now = priceSnapshot(p.variants as never)
        if (!listing.approved_price_snapshot) {
          await approval.updateListings({ id: listing.id, approved_price_snapshot: now })
        } else if (priceChangedTooMuch(listing.approved_price_snapshot, now)) {
          await moveListingWorkflow(container).run({
            input: {
              product_id: p.id,
              move: "price_change",
              actor: "system",
              actor_type: "system",
              reason: "A price changed by more than 30% since approval.",
            },
          })
          continue
        }
      }
      const expected = PRODUCT_STATUS[listing.status]
      if (p.status !== expected) {
        logger.warn(`listing-guard: product ${p.id} was ${p.status}; listing is ${listing.status}, setting ${expected}`)
        await updateProductsWorkflow(container).run({ input: { selector: { id: p.id }, update: { status: expected } } })
      }
    } catch (e) {
      logger.error(`listing-guard: product ${p.id}: ${(e as Error).message}`)
    }
  }
}

export const config: SubscriberConfig = {
  event: ["product.updated", "product-variant.updated"],
}
