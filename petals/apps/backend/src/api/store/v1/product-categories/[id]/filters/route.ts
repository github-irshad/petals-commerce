import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { getAttributeSetForCategory } from "../../../../../../lib/attributes"

/**
 * GET /store/v1/product-categories/:id/filters: the category-specific filters
 * (size, type…) shown once a shopper picks a category (PRD §4).
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_category",
    fields: ["id", "is_active", "is_internal"],
    filters: { id: req.params.id },
  })
  const category = data[0]
  if (!category || !category.is_active || category.is_internal) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Category not found.")
  }
  const set = await getAttributeSetForCategory(req.scope, category.id)
  const filters = (set?.attributes ?? [])
    .filter((a) => a.is_filterable)
    .map(({ code, label, type, options, unit, is_variant_axis }) => ({
      code,
      label,
      type,
      options,
      unit,
      is_variant_axis,
    }))
  res.json({ filters })
}
