import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * Sales are run by the admin as Medusa price lists (board #31). Under the
 * Legal Metrology rules a product can't sell above its MRP, so a price-list
 * price above the variant's declared MRP (#29) is refused here, on both the
 * create and the batch routes.
 */
type Item = { id?: string; variant_id?: string; amount?: number; currency_code?: string }

export async function saleWithinMrp(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const body = (req.body ?? {}) as { prices?: Item[]; create?: Item[]; update?: Item[] }
    const items = [...(body.prices ?? []), ...(body.create ?? []), ...(body.update ?? [])].filter(
      (i) => typeof i?.amount === "number" && (!i.currency_code || i.currency_code.toLowerCase() === "inr")
    )
    if (!items.length) return next()
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

    // Updates may name only the price; find its variant.
    const priceIds = items.filter((i) => !i.variant_id && i.id).map((i) => i.id!)
    if (priceIds.length) {
      const { data } = await query.graph({ entity: "price", fields: ["id", "price_set.variant.id"], filters: { id: priceIds } })
      for (const row of data as { id: string; price_set?: { variant?: { id: string } | null } | null }[]) {
        const item = items.find((i) => i.id === row.id)
        if (item && row.price_set?.variant?.id) item.variant_id = row.price_set.variant.id
      }
    }
    const variantIds = [...new Set(items.map((i) => i.variant_id).filter((v): v is string => !!v))]
    if (!variantIds.length) return next()
    const { data: variants } = await query.graph({
      entity: "product_variant",
      fields: ["id", "title", "product.product_declaration.mrp"],
      filters: { id: variantIds },
    })
    for (const item of items) {
      const v = (variants as any[]).find((x) => x.id === item.variant_id)
      const mrp = v?.product?.product_declaration?.mrp?.[v.id] as number | undefined
      if (mrp && item.amount! > mrp) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `The sale price for "${v.title}" (₹${item.amount}) is above its MRP (₹${mrp}).`)
      }
    }
    next()
  } catch (e) {
    next(e)
  }
}
