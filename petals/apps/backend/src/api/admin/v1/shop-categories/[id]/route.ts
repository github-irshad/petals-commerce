import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updateProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { noteChange } from "../../../../../lib/audit/change"
import { AUDIENCES } from "../../../../../lib/catalogue"
import { hiddenFor, listShopCategories, shopChannelIds, type UpdateShopCategoryType } from "../../../../../lib/shop-categories"

/** POST /admin/v1/shop-categories/:id: show or hide a main category or a sub-category in the shop's menus (#295, EC-334). Its products stay on sale. With `suitable_for`, a shared category such as Bags changes only under Women or Men (EC-348). */
export async function POST(req: AuthenticatedMedusaRequest<UpdateShopCategoryType>, res: MedusaResponse) {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_category",
    fields: ["id", "parent_category.parent_category_id", "metadata"],
    filters: { id: req.params.id },
  })
  // The menus have two levels; anything deeper has no switch.
  if (!data[0] || data[0].parent_category?.parent_category_id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Category not found.")
  const { shown, suitable_for } = req.validatedBody
  const all = await listShopCategories(req.scope, await shopChannelIds(req.scope))
  const shared = all.some((c) => c.id === data[0].id && c.shared)
  if (suitable_for && !shared) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This category isn't shared between Women and Men.")
  const old = data[0].metadata ?? {}
  const before = hiddenFor(old)
  const changed = suitable_for ? [suitable_for] : Object.values(AUDIENCES)
  const after = [...before.filter((a) => !changed.includes(a)), ...(shown ? [] : changed)]
  await updateProductCategoriesWorkflow(req.scope).run({
    input: { selector: { id: data[0].id }, update: { metadata: shared ? { ...old, nav_hidden: false, nav_hidden_for: after } : { ...old, nav_hidden: !shown } } },
  })
  const settings = (hidden: string[]) => Object.fromEntries(Object.values(AUDIENCES).map((a) => [`shown_${a.toLowerCase()}`, !hidden.includes(a)]))
  if (shared) noteChange(req, settings(before), settings(after))
  else noteChange(req, { shown: old.nav_hidden !== true }, { shown })
  const now = await listShopCategories(req.scope, await shopChannelIds(req.scope))
  // A shared category is also under Women and Men; answer with the whole one.
  res.json({ category: [...now, ...now.flatMap((c) => c.children)].find((c) => c.id === data[0].id) })
}
