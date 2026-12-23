import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { searchHelp } from "../../../../../lib/help"

/** GET /store/v1/help/search?q=refund: help centre questions matching every word; empty results are counted for the admin (#184). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const { q, locale } = req.validatedQuery as { q: string; locale?: string }
  res.json({ faqs: await searchHelp(req.scope, "shopper", q, locale) })
}
