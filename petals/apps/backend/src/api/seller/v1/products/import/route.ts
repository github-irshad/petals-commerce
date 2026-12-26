import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { getAttributeSetForCategory } from "../../../../../lib/attributes"
import { MAX_IMPORT_BYTES, planImport, type RowError } from "../../../../../lib/product-import"
import { assertCanAddProducts } from "../../../../../lib/seller-health/access"
import { getSellerContext } from "../../../../../lib/seller-context"
import { brandSalesChannelIds, ensureSellerStockLocation } from "../../../../../lib/seller-stock-location"
import { saveProductDeclarationWorkflow } from "../../../../../workflows/product-declaration"
import { setProductBrandWorkflow } from "../../../../../workflows/product-brand"
import { createSellerProductWorkflow } from "../../../../../workflows/seller-product"
import { setSellerProductAttributesWorkflow } from "../../../../../workflows/seller-product-attributes"

export const ImportProducts = z
  .object({
    category_id: z.string().startsWith("pcat_").max(60),
    csv: z.string().min(1).max(MAX_IMPORT_BYTES),
    // true: only check the file and list the problems; nothing is created
    dry_run: z.boolean().optional(),
  })
  .strict()
export type ImportProductsType = z.infer<typeof ImportProducts>

// Our own MedusaError messages are written for sellers; anything else is
// logged and replaced with a plain message (no raw errors to users).
const GENERIC = "Something went wrong while saving this product. Please try again."

/**
 * POST /seller/v1/products/import (board #111): bulk upload from the
 * category's CSV template. Every row is checked first; bad rows are listed
 * with the line number and reason, and the good products are created as
 * drafts (with brand, details and legal label) for the seller to add
 * photos to and send for review.
 */
export async function POST(req: AuthenticatedMedusaRequest<ImportProductsType>, res: MedusaResponse) {
  const { sellerId, sellerUserId, sellerStatus } = await getSellerContext(req)
  assertCanAddProducts(sellerStatus)
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const shown = (e: unknown) => {
    if (MedusaError.isMedusaError(e) && e.type !== MedusaError.Types.DB_ERROR && e.type !== MedusaError.Types.UNEXPECTED_STATE) return e.message
    logger.error(`Bulk import: a product failed to save: ${(e as Error)?.message ?? e}`)
    return GENERIC
  }
  const { category_id, csv, dry_run } = req.validatedBody
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: cats } = await query.graph({ entity: "product_category", fields: ["id"], filters: { id: category_id, is_active: true, is_internal: false } })
  if (!cats[0]) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a category from the list.")
  const set = await getAttributeSetForCategory(req.scope, category_id)
  if (!set) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This category isn't ready for products yet.")

  const plan = planImport(csv, set, category_id)
  if (dry_run) {
    return res.json({ dry_run: true, rows: plan.rows, ready: plan.products.map((p) => ({ product_ref: p.product_ref, title: p.product.title, rows: p.rows })), errors: plan.errors, created: [] })
  }

  const errors: RowError[] = [...plan.errors]
  const created: { product_ref: string; id: string; title: string; rows: number[]; note?: string }[] = []
  const locationId = plan.products.length ? await ensureSellerStockLocation(req.scope, sellerId) : null
  const channels = plan.products.length ? await brandSalesChannelIds(req.scope) : []

  for (const p of plan.products) {
    let id: string
    try {
      const { result } = await createSellerProductWorkflow(req.scope).run({
        input: { seller_id: sellerId, location_id: locationId!, sales_channel_ids: channels, product: p.product },
      })
      id = result.id
    } catch (e) {
      errors.push({ row: p.rows[0], product_ref: p.product_ref, message: shown(e) })
      continue
    }
    // The draft exists now; a later step that fails is reported but keeps the draft.
    let note: string | undefined
    try {
      if (p.brand) {
        await setProductBrandWorkflow(req.scope).run({ input: { product_id: id, name: p.brand, seller_id: sellerId, actor: sellerUserId, actor_type: "seller" } })
      }
      if (Object.keys(p.attributes).length) {
        await setSellerProductAttributesWorkflow(req.scope).run({ input: { seller_id: sellerId, seller_user_id: sellerUserId, product_id: id, values: p.attributes } })
      }
      const { data } = await query.graph({ entity: "product", fields: ["variants.id", "variants.title"], filters: { id } })
      const mrp: Record<string, number> = {}
      for (const v of data[0]?.variants ?? []) if (v && p.mrp[v.title] !== undefined) mrp[v.id] = p.mrp[v.title]
      await saveProductDeclarationWorkflow(req.scope).run({
        input: { product_id: id, seller_id: sellerId, actor: sellerUserId, actor_type: "seller", declaration: { ...(p.declaration ?? {}), mrp } as never },
      })
    } catch (e) {
      note = `Saved as a draft, but some details weren't: ${shown(e)} Fix them from Products.`
    }
    created.push({ product_ref: p.product_ref, id, title: p.product.title, rows: p.rows, ...(note ? { note } : {}) })
  }
  res.json({ dry_run: false, rows: plan.rows, ready: [], errors: errors.sort((a, b) => a.row - b.row), created })
}
