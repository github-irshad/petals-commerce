import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import SellerProductLink from "../links/seller-product"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

type Undo = { previous: string | null; next: string | null; product_id: string }

/**
 * Moves a product to another seller (board #192, admin only). Products carry
 * their seller (CLAUDE.md), so this is the only way to change it. Refused
 * for suspended sellers, like product creation.
 */
const setSellerStep = createStep(
  "set-product-seller",
  async (input: { product_id: string; seller_id: string }, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const { data: products } = await query.graph({ entity: "product", fields: ["id"], filters: { id: input.product_id } })
    if (!products[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
    const [seller] = await sellers.listSellers({ id: input.seller_id }, { select: ["id", "status"] })
    if (!seller) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That seller doesn't exist.")
    if (["suspended", "closed"].includes(seller.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A suspended or closed seller can't take products.")

    const { data: current } = await query.graph({
      entity: SellerProductLink.entryPoint,
      fields: ["seller_id"],
      filters: { product_id: input.product_id },
    })
    const previous = (current[0]?.seller_id as string | undefined) ?? null
    const undo: Undo = { previous, next: null, product_id: input.product_id }
    if (previous === seller.id) return new StepResponse({ seller_id: seller.id }, undo)
    if (previous) {
      await link.dismiss({ [SELLER_MODULE]: { seller_id: previous }, [Modules.PRODUCT]: { product_id: input.product_id } })
    }
    await link.create({ [SELLER_MODULE]: { seller_id: seller.id }, [Modules.PRODUCT]: { product_id: input.product_id } })
    return new StepResponse({ seller_id: seller.id }, { ...undo, next: seller.id })
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo?.next) return
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    const productId = undo.product_id
    await link.dismiss({ [SELLER_MODULE]: { seller_id: undo.next }, [Modules.PRODUCT]: { product_id: productId } })
    if (undo.previous) {
      await link.create({ [SELLER_MODULE]: { seller_id: undo.previous }, [Modules.PRODUCT]: { product_id: productId } })
    }
  }
)

export const setProductSellerWorkflow = createWorkflow(
  "set-product-seller",
  (input: { product_id: string; seller_id: string }) => new WorkflowResponse(setSellerStep(input))
)
