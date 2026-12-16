import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { CreateProductRequestType } from "../../../../lib/product-request"
import { PRODUCT_REQUEST_MODULE } from "../../../../modules/product-request"
import type ProductRequestModuleService from "../../../../modules/product-request/service"

/**
 * POST /store/v1/product-requests (board #95): a shopper tells us what they
 * were looking for. Turnstile and a rate limit run in the middlewares.
 */
export async function POST(req: MedusaStoreRequest<CreateProductRequestType>, res: MedusaResponse) {
  const channel = req.publishable_key_context?.sales_channel_ids?.[0]
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This store can't take requests.")
  const svc: ProductRequestModuleService = req.scope.resolve(PRODUCT_REQUEST_MODULE)
  const b = req.validatedBody
  await svc.createProductRequests({ sales_channel_id: channel, query: b.query, details: b.details ?? null, email: b.email?.toLowerCase() ?? null })
  res.status(201).json({ ok: true })
}
