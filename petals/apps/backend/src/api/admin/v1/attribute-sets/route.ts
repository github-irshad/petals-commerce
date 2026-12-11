import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** GET /admin/v1/attribute-sets: every set with its attributes and categories. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "attribute_set",
    fields: ["id", "handle", "name", "description", "attributes.*", "product_categories.id", "product_categories.name"],
    pagination: { skip: 0, take: 50 },
  })
  res.json({ attribute_sets: data, count: metadata?.count ?? data.length })
}
