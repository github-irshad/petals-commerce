import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { COMPLIANCE_MODULE } from "../modules/compliance"
import type ComplianceModuleService from "../modules/compliance/service"
import { loadDeclarationState, type Declaration } from "../lib/declaration"
import { assertSellerOwnsProduct } from "./seller-product"
import { moveListingWorkflow } from "./product-listing"

/**
 * Save a product's Legal Metrology declaration (board #29). Sellers: only
 * their own products, locked while under review, and a change to a live
 * product sends it back to review. Admins: any product, no review move.
 */
export type SaveDeclarationInput = {
  product_id: string
  declaration: Declaration
  seller_id?: string
  actor: string
  actor_type: "seller" | "admin"
}

type Undo = { id: string; before: Record<string, unknown> | null; created: boolean }

const saveStep = createStep(
  "save-product-declaration",
  async (input: SaveDeclarationInput, { container }) => {
    if (input.seller_id) await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "product", fields: ["listing.status"], filters: { id: input.product_id } })
    if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
    const status = data[0].listing?.status as string | undefined
    if (input.actor_type === "seller" && status === "pending") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its legal details.")
    }
    const { declaration: existing, variants } = await loadDeclarationState(container, input.product_id)
    // MRP only for this product's own variants, and never below the selling price.
    const ids = new Set(variants.map((v) => v.id))
    for (const [variantId, mrp] of Object.entries(input.declaration.mrp ?? {})) {
      if (!ids.has(variantId)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "MRP given for a variant that isn't part of this product.")
      const price = variants.find((v) => v.id === variantId)?.price
      if (price !== null && price !== undefined && price > mrp) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `The MRP (₹${mrp}) can't be below the selling price (₹${price}).`)
      }
    }
    const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
    const fields = { ...input.declaration, mrp: { ...(existing?.mrp ?? {}), ...(input.declaration.mrp ?? {}) } }
    if (existing) {
      const { id, ...before } = existing as Record<string, unknown>
      await compliance.updateProductDeclarations({ id: existing.id, ...fields } as never)
      return new StepResponse({ live: status === "live" }, { id: String(id), before, created: false } as Undo)
    }
    const created = await compliance.createProductDeclarations(fields as never)
    await container.resolve(ContainerRegistrationKeys.LINK).create({
      [Modules.PRODUCT]: { product_id: input.product_id },
      [COMPLIANCE_MODULE]: { product_declaration_id: created.id },
    })
    return new StepResponse({ live: status === "live" }, { id: created.id, before: null, created: true } as Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo) return
    const compliance: ComplianceModuleService = container.resolve(COMPLIANCE_MODULE)
    if (undo.created) await compliance.deleteProductDeclarations(undo.id)
    else if (undo.before) await compliance.updateProductDeclarations({ id: undo.id, ...undo.before } as never)
  }
)

export const saveProductDeclarationWorkflow = createWorkflow("save-product-declaration", (input: SaveDeclarationInput) => {
  const result = saveStep(input)
  when({ input, result }, ({ input, result }) => input.actor_type === "seller" && result.live).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.actor,
        actor_type: "seller" as const,
        reason: "The seller changed the product's legal details.",
      })),
    })
  })
  return new WorkflowResponse(transform({ input, result }, ({ input, result }) => ({ back_to_review: input.actor_type === "seller" && result.live })))
})
