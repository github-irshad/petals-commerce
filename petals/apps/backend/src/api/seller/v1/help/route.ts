import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { helpFor } from "../../../../lib/help"
import { getSellerContext } from "../../../../lib/seller-context"

/** GET /seller/v1/help?page=products: all "?" tips and the FAQs for that page (#112). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await getSellerContext(req, { allowOnboarding: true })
  const { page, locale } = req.validatedQuery as { page?: string; locale?: string }
  res.json(await helpFor(req.scope, "seller", { page, locale }))
}
