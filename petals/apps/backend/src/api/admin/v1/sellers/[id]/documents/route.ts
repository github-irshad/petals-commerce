import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../modules/seller/service"
import { DOCUMENT_LABELS, requiredDocuments } from "../../../../../../lib/seller-documents"
import { parseSellerId } from "../../validators"

/** GET /admin/v1/sellers/:id/documents: the seller's documents for review (no file contents). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const seller = await sellers.retrieveSeller(parseSellerId(req.params.id), { relations: ["documents"] })
  const required = requiredDocuments({
    selling_categories: seller.selling_categories as string[] | null,
    sells_other_brands: seller.sells_other_brands,
  })
  res.json({
    required: required.map((type) => ({ type, label: DOCUMENT_LABELS[type] })),
    selling_categories: seller.selling_categories ?? [],
    sells_other_brands: seller.sells_other_brands,
    grievance_contact: seller.grievance_contact,
    documents: (seller.documents ?? [])
      .filter(Boolean)
      .map((d) => ({
        id: d!.id,
        type: d!.type,
        label: DOCUMENT_LABELS[d!.type],
        status: d!.status,
        mime_type: d!.mime_type,
        size_bytes: d!.size_bytes,
        uploaded_at: d!.created_at,
        review_note: d!.review_note,
      })),
  })
}
