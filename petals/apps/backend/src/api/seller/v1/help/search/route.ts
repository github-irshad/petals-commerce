import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { searchHelp } from "../../../../../lib/help"
import { getSellerContext } from "../../../../../lib/seller-context"

/** GET /seller/v1/help/search?q=: FAQs matching every word; empty results are counted for the admin (#112). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await getSellerContext(req, { allowOnboarding: true })
  const { q, locale } = req.validatedQuery as { q: string; locale?: string }
  res.json({ faqs: await searchHelp(req.scope, "seller", q, locale) })
}
