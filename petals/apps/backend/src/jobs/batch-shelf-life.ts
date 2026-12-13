import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { findSellerStockLocation } from "../lib/seller-stock-location"
import { refreshBatchStatusWorkflow, syncBatchStockWorkflow } from "../workflows/stock-batch"

/**
 * Daily (board #110): batches with less than their category's minimum shelf
 * life come off sale, expired ones are marked expired, and the variants'
 * stock is set to what's still on sale. Runs on the worker.
 */
export default async function batchShelfLife(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { result } = await refreshBatchStatusWorkflow(container).run({ input: {} })
  const bySeller = new Map<string, string[]>()
  for (const key of result.variants) {
    const [sellerId, variantId] = key.split("|")
    bySeller.set(sellerId, [...(bySeller.get(sellerId) ?? []), variantId])
  }
  for (const [sellerId, variantIds] of bySeller) {
    const locationId = await findSellerStockLocation(container, sellerId)
    if (locationId) await syncBatchStockWorkflow(container).run({ input: { variant_ids: variantIds, location_id: locationId } })
  }
  logger.info(`Batch shelf life: ${result.changed} batch status change(s), ${result.variants.length} variant(s) restocked.`)
}

export const config = {
  name: "batch-shelf-life",
  // 00:30 IST every day
  schedule: "0 19 * * *",
}
