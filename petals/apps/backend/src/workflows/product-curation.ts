import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { CURATION_MODULE } from "../modules/curation"
import type CurationModuleService from "../modules/curation/service"
import type { SaveCurationType } from "../lib/curation"

/**
 * Save Mike's curation for a product (board #84). Admin only. "Pairs well
 * with" may only name other existing products, without duplicates.
 */
export type SaveCurationInput = { product_id: string; curation: SaveCurationType }
type Undo = { id: string; before: Record<string, unknown> | null }

const saveCurationStep = createStep(
  "save-product-curation",
  async (input: SaveCurationInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "product", fields: ["id", "product_curation.*"], filters: { id: input.product_id } })
    if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")

    const pairs = input.curation.pairs_with_product_ids
    if (pairs) {
      if (new Set(pairs).size !== pairs.length || pairs.includes(input.product_id)) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "\"Pairs well with\" can't repeat a product or include the product itself.")
      }
      if (pairs.length) {
        const { data: found } = await query.graph({ entity: "product", fields: ["id"], filters: { id: pairs } })
        if (found.length !== pairs.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "\"Pairs well with\" names a product that doesn't exist.")
      }
    }

    const curation: CurationModuleService = container.resolve(CURATION_MODULE)
    const existing = data[0].product_curation as Record<string, unknown> | null | undefined
    if (existing) {
      const { id, created_at: _c, updated_at: _u, deleted_at: _d, ...before } = existing
      await curation.updateProductCurations({ id: String(id), ...input.curation } as never)
      return new StepResponse(String(id), { id: String(id), before } as Undo)
    }
    const created = await curation.createProductCurations(input.curation as never)
    await container.resolve(ContainerRegistrationKeys.LINK).create({
      [Modules.PRODUCT]: { product_id: input.product_id },
      [CURATION_MODULE]: { product_curation_id: created.id },
    })
    return new StepResponse(created.id, { id: created.id, before: null } as Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo) return
    const curation: CurationModuleService = container.resolve(CURATION_MODULE)
    if (undo.before) await curation.updateProductCurations({ id: undo.id, ...undo.before } as never)
    else {
      await container.resolve(ContainerRegistrationKeys.LINK).dismiss({ [CURATION_MODULE]: { product_curation_id: undo.id } } as never).catch(() => undefined)
      await curation.deleteProductCurations(undo.id)
    }
  }
)

export const saveProductCurationWorkflow = createWorkflow("save-product-curation", (input: SaveCurationInput) => {
  return new WorkflowResponse(saveCurationStep(input))
})
