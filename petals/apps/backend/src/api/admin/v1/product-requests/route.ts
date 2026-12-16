import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PRODUCT_REQUEST_MODULE } from "../../../../modules/product-request"
import type ProductRequestModuleService from "../../../../modules/product-request/service"

/** GET /admin/v1/product-requests?status=&limit=&offset=: shoppers' requests, newest first (#95). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, limit, offset } = req.validatedQuery as { status?: "new" | "reviewed" | "added" | "declined"; limit: number; offset: number }
  const svc: ProductRequestModuleService = req.scope.resolve(PRODUCT_REQUEST_MODULE)
  const [rows, count] = await svc.listAndCountProductRequests(status ? { status } : {}, { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset })
  res.json({ product_requests: rows, count, limit, offset })
}
