import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { getAttributeSetForCategory } from "../../../../../../lib/attributes"
import { importColumns, importTemplate } from "../../../../../../lib/product-import"
import { getSellerContext } from "../../../../../../lib/seller-context"

/**
 * GET /seller/v1/products/import/template?category_id=: the CSV template for
 * one category (#111). Columns come from its attribute set. With
 * format=json, the columns and what goes in each, for the upload page.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await getSellerContext(req)
  const categoryId = String(req.query.category_id ?? "")
  if (!/^pcat_[A-Za-z0-9]{10,40}$/.test(categoryId)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a category.")
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product_category", fields: ["id", "handle"], filters: { id: categoryId, is_active: true, is_internal: false } })
  const set = data[0] ? await getAttributeSetForCategory(req.scope, categoryId) : null
  if (!data[0] || !set) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Category not found.")
  if (req.query.format === "json") {
    return res.json({
      columns: importColumns(set),
      attributes: set.attributes.map(({ label, type, options, unit, is_required, is_variant_axis }) => ({ label, type, options, unit, is_required, is_variant_axis })),
      tracks_batches: set.tracks_batches,
      requires_lab_report: set.requires_lab_report,
    })
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8")
  res.setHeader("Content-Disposition", `attachment; filename="products-${String(data[0].handle).replace(/[^a-z0-9-]/g, "")}.csv"`)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.status(200).send(importTemplate(set))
}
