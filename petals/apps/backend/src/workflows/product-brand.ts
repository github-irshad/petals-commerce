import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_BRAND_MODULE } from "../modules/product-brand"
import type ProductBrandModuleService from "../modules/product-brand/service"
import { brandHandle } from "../lib/product-brand"
import { assertSellerOwnsProduct } from "./seller-product"
import { moveListingWorkflow } from "./product-listing"

/**
 * Set or clear a product's brand (board #204). The brand is found by its
 * handle or created. Sellers: own products only, locked while under review,
 * and a change to a live product sends it back to review.
 */
export type SetBrandInput = { product_id: string; name: string | null; seller_id?: string; actor: string; actor_type: "seller" | "admin" }
type Undo = { product_id: string; before: string | null; created: string | null }

const link = (productId: string, brandId: string) => ({
  [Modules.PRODUCT]: { product_id: productId },
  [PRODUCT_BRAND_MODULE]: { product_brand_id: brandId },
})

const setBrandStep = createStep(
  "set-product-brand",
  async (input: SetBrandInput, { container }) => {
    if (input.seller_id) await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "product", fields: ["id", "listing.status", "product_brand.id"], filters: { id: input.product_id } })
    if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
    const row = data[0] as { listing?: { status?: string } | null; product_brand?: { id: string } | null }
    const status = row.listing?.status
    if (input.actor_type === "seller" && status === "pending") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its brand.")
    }
    const brands: ProductBrandModuleService = container.resolve(PRODUCT_BRAND_MODULE)
    const links = container.resolve(ContainerRegistrationKeys.LINK)
    const before = row.product_brand?.id ?? null

    let target: string | null = null
    let created: string | null = null
    if (input.name) {
      const handle = brandHandle(input.name)
      const [found] = await brands.listProductBrands({ handle })
      if (found) target = found.id
      else {
        const brand = await brands.createProductBrands({ name: input.name.trim(), handle })
        target = created = brand.id
      }
    }
    const changed = before !== target
    if (changed) {
      if (before) await links.dismiss(link(input.product_id, before))
      if (target) await links.create(link(input.product_id, target))
    }
    return new StepResponse({ changed, live: status === "live" }, { product_id: input.product_id, before, created, after: target } as Undo & { after: string | null })
  },
  async (undo, { container }) => {
    if (!undo) return
    const links = container.resolve(ContainerRegistrationKeys.LINK)
    const u = undo as Undo & { after: string | null }
    if (u.after !== u.before) {
      if (u.after) await links.dismiss(link(u.product_id, u.after)).catch(() => undefined)
      if (u.before) await links.create(link(u.product_id, u.before)).catch(() => undefined)
    }
    if (u.created) await (container.resolve(PRODUCT_BRAND_MODULE) as ProductBrandModuleService).deleteProductBrands(u.created)
  }
)

export const setProductBrandWorkflow = createWorkflow("set-product-brand", (input: SetBrandInput) => {
  const result = setBrandStep(input)
  when({ input, result }, ({ input, result }) => input.actor_type === "seller" && result.live && result.changed).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.actor,
        actor_type: "seller" as const,
        reason: "The seller changed the product's brand.",
      })),
    })
  })
  return new WorkflowResponse(transform({ input, result }, ({ input, result }) => ({ back_to_review: input.actor_type === "seller" && result.live && result.changed })))
})
