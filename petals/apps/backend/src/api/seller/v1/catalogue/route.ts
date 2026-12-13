import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getAttributeSetForCategory } from "../../../../lib/attributes"
import { getSellerContext } from "../../../../lib/seller-context"
import { brandSalesChannelIds } from "../../../../lib/seller-stock-location"
import { getBrandConfigForSalesChannels } from "../../../../lib/brand-config"

/**
 * GET /seller/v1/catalogue: what the add-product form needs (#109): the
 * shop's categories, each with its attribute set (fields, which are
 * required, which are variant axes like size, whether a lab report is
 * needed), and the default return window. Fields are never hard-coded in
 * the form; they come from here.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await getSellerContext(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_category",
    fields: ["id", "name", "handle", "parent_category_id", "rank"],
    filters: { is_active: true, is_internal: false },
  })
  const categories = await Promise.all(
    (data as { id: string; name: string; handle: string; parent_category_id: string | null; rank: number }[])
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
      .map(async (c) => {
        const set = await getAttributeSetForCategory(req.scope, c.id)
        return {
          id: c.id,
          name: c.name,
          handle: c.handle,
          parent_id: c.parent_category_id,
          attribute_set: set
            ? {
                handle: set.handle,
                name: set.name,
                requires_lab_report: set.requires_lab_report,
                tracks_batches: set.tracks_batches,
                min_shelf_life_months: set.min_shelf_life_months,
                attributes: set.attributes.map(({ code, label, type, options, unit, is_required, is_variant_axis }) => ({
                  code,
                  label,
                  type,
                  options,
                  unit,
                  is_required,
                  is_variant_axis,
                })),
              }
            : null,
        }
      })
  )
  const brand = await getBrandConfigForSalesChannels(req.scope, await brandSalesChannelIds(req.scope), ["return_window_days"])
  res.json({ categories, return_window_days: brand?.return_window_days ?? null })
}
