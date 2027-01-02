import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updateProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { noteChange } from "../../../../../lib/audit/change"
import { listShopCategories, shopChannelIds, type UpdateShopCategoryType } from "../../../../../lib/shop-categories"

/** POST /admin/v1/shop-categories/:id: show or hide a category in the shop's menus (#295). Its products stay on sale. */
export async function POST(req: AuthenticatedMedusaRequest<UpdateShopCategoryType>, res: MedusaResponse) {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_category",
    fields: ["id", "parent_category_id", "metadata"],
    filters: { id: req.params.id },
  })
  if (!data[0] || data[0].parent_category_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Category not found.")
  await updateProductCategoriesWorkflow(req.scope).run({
    input: { selector: { id: data[0].id }, update: { metadata: { ...(data[0].metadata ?? {}), nav_hidden: !req.validatedBody.shown } } },
  })
  noteChange(req, { shown: data[0].metadata?.nav_hidden !== true }, { shown: req.validatedBody.shown })
  const all = await listShopCategories(req.scope, await shopChannelIds(req.scope))
  res.json({ category: all.find((c) => c.id === data[0].id) })
}
