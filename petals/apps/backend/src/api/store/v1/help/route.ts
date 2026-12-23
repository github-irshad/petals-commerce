import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { helpFor } from "../../../../lib/help"

/** GET /store/v1/help?page=orders: the help centre's published questions, all or one topic (#184). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const { page, locale } = req.validatedQuery as { page?: string; locale?: string }
  const { faqs } = await helpFor(req.scope, "shopper", { page, locale })
  res.json({ faqs })
}
