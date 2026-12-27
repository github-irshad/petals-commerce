import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { moneyRulesAt } from "../../../../lib/money-rules"
import { refundTerms, refusedCodTerms } from "../../../../lib/who-pays"
import { MedusaError } from "@medusajs/framework/utils"
import {
  getBrandConfigForSalesChannels,
  PUBLIC_BRAND_CONFIG_FIELDS,
} from "../../../../lib/brand-config"

/**
 * GET /store/v1/brand-config
 * The public settings of the brand that owns the request's publishable key,
 * and what comes off a refund in each case for an order placed now (#267), so
 * shoppers know before they buy.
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
  const { rules } = await moneyRulesAt(req.scope, new Date())
  const refusedCod = refusedCodTerms(rules)
  res.json({ brand_config: config, refund_terms: { ...refundTerms(rules, { online: true }), ...(refusedCod ? { refused_cod: refusedCod } : {}) } })
}
