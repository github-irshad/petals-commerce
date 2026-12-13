import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { STOCK_BATCH_MODULE } from "../modules/stock-batch"
import type StockBatchModuleService from "../modules/stock-batch/service"
import { getAttributeSetForProduct } from "../lib/attributes"
import { endOfMonth, onSaleQuantity, statusNow, type BatchRow } from "../lib/batches"
import { assertSellerOwnsProduct, setSellerStockStep } from "./seller-product"

/**
 * Stock by batch (board #110). The seller adds batches and corrects their
 * quantities; the variant's Medusa stock at the seller's location is always
 * set to the sum of on-sale batches, in the same workflow.
 */
type Container = Pick<MedusaContainer, "resolve">

/** The variant belongs to the product, and the product's category counts stock by batch. */
export async function assertBatchVariant(container: Container, sellerId: string, productId: string, variantId: string) {
  await assertSellerOwnsProduct(container as never, sellerId, productId)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["id", "product_id", "manage_inventory"],
    filters: { id: variantId, product_id: productId },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Variant not found.")
  const set = await getAttributeSetForProduct(container as never, productId)
  if (!set?.tracks_batches) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product's stock isn't counted by batch.")
  return set
}

export type AddBatchInput = {
  seller_id: string
  product_id: string
  variant_id: string
  location_id: string
  batch_number: string
  made_on: string
  best_before: string
  quantity: number
}

const addBatchStep = createStep(
  "add-stock-batch",
  async (input: AddBatchInput, { container }) => {
    const set = await assertBatchVariant(container, input.seller_id, input.product_id, input.variant_id)
    if (input.best_before <= input.made_on) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Best before must be after the made date.")
    const batches: StockBatchModuleService = container.resolve(STOCK_BATCH_MODULE)
    const [dupe] = await batches.listBatches({ variant_id: input.variant_id, batch_number: input.batch_number })
    if (dupe) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Batch ${input.batch_number} is already added for this variant.`)
    const expires_at = endOfMonth(input.best_before)
    const created = await batches.createBatches({
      variant_id: input.variant_id,
      product_id: input.product_id,
      seller_id: input.seller_id,
      batch_number: input.batch_number,
      made_on: input.made_on,
      best_before: input.best_before,
      expires_at,
      quantity: input.quantity,
      status: statusNow({ expires_at, status: "live" }, set.min_shelf_life_months),
    })
    return new StepResponse(created, created.id)
  },
  async (id, { container }) => {
    if (id) await (container.resolve(STOCK_BATCH_MODULE) as StockBatchModuleService).deleteBatches(id)
  }
)

export type UpdateBatchInput = {
  seller_id: string
  product_id: string
  batch_id: string
  location_id: string
  quantity?: number
  recall?: boolean
}

const updateBatchStep = createStep(
  "update-stock-batch",
  async (input: UpdateBatchInput, { container }) => {
    const batches: StockBatchModuleService = container.resolve(STOCK_BATCH_MODULE)
    const [b] = await batches.listBatches({ id: input.batch_id, product_id: input.product_id, seller_id: input.seller_id })
    if (!b) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Batch not found.")
    await assertSellerOwnsProduct(container as never, input.seller_id, input.product_id)
    if (b.status === "recalled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This batch was recalled and can't be changed.")
    const update: Record<string, unknown> = { id: b.id }
    if (input.quantity !== undefined) update.quantity = input.quantity
    if (input.recall) update.status = "recalled"
    await batches.updateBatches(update as never)
    return new StepResponse({ variant_id: b.variant_id }, { id: b.id, quantity: b.quantity, status: b.status })
  },
  async (before, { container }) => {
    if (before) await (container.resolve(STOCK_BATCH_MODULE) as StockBatchModuleService).updateBatches(before as never)
  }
)

/** Sum of on-sale batches per variant, as stock levels for setSellerStockStep. */
const batchStockStep = createStep("batch-stock-levels", async ({ variant_ids, location_id }: { variant_ids: string[]; location_id: string }, { container }) => {
  const batches: StockBatchModuleService = container.resolve(STOCK_BATCH_MODULE)
  const rows = (await batches.listBatches({ variant_id: variant_ids })) as unknown as (BatchRow & { variant_id: string })[]
  return new StepResponse({
    location_id,
    levels: variant_ids.map((v) => ({ variant_id: v, quantity: onSaleQuantity(rows.filter((r) => r.variant_id === v)) })),
  })
})

export const addStockBatchWorkflow = createWorkflow("add-stock-batch", (input: AddBatchInput) => {
  const batch = addBatchStep(input)
  const levels = batchStockStep(transform(input, (i) => ({ variant_ids: [i.variant_id], location_id: i.location_id })))
  setSellerStockStep(levels)
  return new WorkflowResponse(batch)
})

export const updateStockBatchWorkflow = createWorkflow("update-stock-batch", (input: UpdateBatchInput) => {
  const updated = updateBatchStep(input)
  const levels = batchStockStep(transform({ input, updated }, ({ input, updated }) => ({ variant_ids: [updated.variant_id], location_id: input.location_id })))
  setSellerStockStep(levels)
  return new WorkflowResponse(updated)
})

/** Daily job: batches move off sale or expire; their variants' stock follows. */
export type RefreshInput = { now?: string }

const refreshStep = createStep(
  "refresh-batch-status",
  async (input: RefreshInput, { container }) => {
    const now = input.now ? new Date(input.now) : new Date()
    const batches: StockBatchModuleService = container.resolve(STOCK_BATCH_MODULE)
    const rows = (await batches.listBatches({ status: ["live", "off_sale"] })) as unknown as (BatchRow & { variant_id: string; product_id: string; seller_id: string })[]
    const minByProduct = new Map<string, number>()
    const changes: { id: string; status: string; before: string }[] = []
    for (const b of rows) {
      if (!minByProduct.has(b.product_id)) {
        const set = await getAttributeSetForProduct(container as never, b.product_id).catch(() => null)
        minByProduct.set(b.product_id, set?.min_shelf_life_months ?? 6)
      }
      const next = statusNow(b, minByProduct.get(b.product_id)!, now)
      if (next !== b.status) changes.push({ id: b.id, status: next, before: b.status })
    }
    if (changes.length) await batches.updateBatches(changes.map(({ id, status }) => ({ id, status })) as never)
    const touched = rows.filter((r) => changes.some((c) => c.id === r.id))
    return new StepResponse(
      { changed: changes.length, variants: [...new Set(touched.map((t) => `${t.seller_id}|${t.variant_id}`))] },
      changes.map(({ id, before }) => ({ id, status: before }))
    )
  },
  async (undo, { container }) => {
    if (undo?.length) await (container.resolve(STOCK_BATCH_MODULE) as StockBatchModuleService).updateBatches(undo as never)
  }
)

export const refreshBatchStatusWorkflow = createWorkflow("refresh-batch-status", (input: RefreshInput) => {
  return new WorkflowResponse(refreshStep(input))
})

/** Set the variants' stock at a seller's location to their on-sale batches. */
export const syncBatchStockWorkflow = createWorkflow("sync-batch-stock", (input: { variant_ids: string[]; location_id: string }) => {
  setSellerStockStep(batchStockStep(input))
  return new WorkflowResponse(input.variant_ids)
})
