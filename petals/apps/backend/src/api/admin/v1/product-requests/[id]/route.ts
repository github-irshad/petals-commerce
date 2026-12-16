import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { UpdateProductRequestType } from "../../../../../lib/product-request"
import { PRODUCT_REQUEST_MODULE } from "../../../../../modules/product-request"
import type ProductRequestModuleService from "../../../../../modules/product-request/service"

/** POST /admin/v1/product-requests/:id: set the status or a note (#95). */
export async function POST(req: AuthenticatedMedusaRequest<UpdateProductRequestType>, res: MedusaResponse) {
  const svc: ProductRequestModuleService = req.scope.resolve(PRODUCT_REQUEST_MODULE)
  const [row] = await svc.listProductRequests({ id: req.params.id }, { take: 1 })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
  res.json({ product_request: await svc.updateProductRequests({ id: row.id, ...req.validatedBody }) })
}
