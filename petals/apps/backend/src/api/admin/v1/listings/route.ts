import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { AdminListingsQueryType } from "../products/validators"

/**
 * GET /admin/v1/listings: the product review queue (default: pending,
 * oldest submitted first), with each product and its seller.
 */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminListingsQueryType>, res: MedusaResponse) {
  const { status, limit, offset } = req.validatedQuery as AdminListingsQueryType
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "listing",
    fields: [
      "id",
      "status",
      "submitted_at",
      "reviewed_at",
      "sent_back_reason",
      "product.id",
      "product.title",
      "product.handle",
      "product.thumbnail",
      "product.seller.id",
      "product.seller.display_name",
    ],
    filters: { status },
    pagination: { skip: offset, take: limit, order: { submitted_at: "ASC", created_at: "ASC" } },
  })
  res.json({ listings: data, count: metadata?.count ?? data.length, limit, offset })
}
