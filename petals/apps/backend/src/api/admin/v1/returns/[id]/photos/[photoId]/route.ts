import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../../../modules/order-care/service"
import { decryptFile } from "../../../../../../../lib/sensitive-data"
import { getPrivateStorage } from "../../../../../../../lib/private-storage"

/** GET /admin/v1/returns/:id/photos/:photoId (#45): one photo of this return (WebP, never cached). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [p] = /^rpho_[A-Za-z0-9]{1,60}$/.test(req.params.photoId) ? await care.listReturnPhotos({ id: req.params.photoId, return_request_id: req.params.id }, { take: 1 }) : []
  if (!p) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Photo not found.")
  const file = decryptFile(await getPrivateStorage().get(p.file_key), p.file_key)
  res.setHeader("content-type", "image/webp")
  res.setHeader("cache-control", "private, no-store")
  res.setHeader("x-content-type-options", "nosniff")
  res.setHeader("content-security-policy", "default-src 'none'; sandbox")
  res.send(file)
}
