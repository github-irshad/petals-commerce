import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import {
  getBrandConfigForSalesChannels,
  PUBLIC_BRAND_CONFIG_FIELDS,
} from "../../../../lib/brand-config"

/**
 * GET /store/v1/brand-config
 * The public settings of the brand that owns the request's publishable key.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const config = await getBrandConfigForSalesChannels(
    req.scope,
    req.publishable_key_context?.sales_channel_ids ?? [],
    PUBLIC_BRAND_CONFIG_FIELDS
  )
  if (!config) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No brand settings for this store.")
  }
  res.json({ brand_config: config })
}
