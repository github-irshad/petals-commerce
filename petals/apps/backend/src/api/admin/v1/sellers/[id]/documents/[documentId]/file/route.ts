import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../../../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../../../modules/seller/service"
import { getPrivateStorage } from "../../../../../../../../lib/private-storage"
import { decryptFile } from "../../../../../../../../lib/sensitive-data"
import { parseSellerId } from "../../../../validators"

/**
 * GET /admin/v1/sellers/:id/documents/:documentId/file: download one
 * document for review. Admin only; always an attachment, never rendered
 * inline; not cached. The document must belong to the seller in the URL.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellerId = parseSellerId(req.params.id)
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [doc] = await sellers.listSellerDocuments({ id: req.params.documentId, seller_id: sellerId })
  if (!doc) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Document not found.")
  }
  const file = decryptFile(await getPrivateStorage().get(doc.file_key), doc.file_key)
  const ext = doc.file_key.split(".").slice(-2, -1)[0] ?? "bin"
  res.setHeader("Content-Type", doc.mime_type)
  res.setHeader("Content-Disposition", `attachment; filename="${doc.type}-${doc.id}.${ext}"`)
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox")
  res.status(200).send(file)
}
