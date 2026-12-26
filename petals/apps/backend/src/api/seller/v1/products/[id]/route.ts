import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import SellerProductLink from "../../../../../links/seller-product"
import { getSellerContext } from "../../../../../lib/seller-context"
import { findSellerStockLocation } from "../../../../../lib/seller-stock-location"
import { isBasePrice } from "../../../../../lib/listing"
import { assertSellerOwnsProduct, updateSellerProductWorkflow } from "../../../../../workflows/seller-product"
import { SELLER_PRODUCT_FIELDS } from "../route"
import type { SellerUpdateProductType } from "../../validators"

const DETAIL_FIELDS = [
  ...SELLER_PRODUCT_FIELDS,
  "product.subtitle",
  "product.description",
  "product.images.id",
  "product.images.url",
  "product.categories.id",
  "product.categories.name",
  "product.options.title",
  "product.options.values.value",
  "product.variants.id",
  "product.variants.title",
  "product.variants.sku",
  "product.variants.weight",
  "product.variants.length",
  "product.variants.width",
  "product.variants.height",
  "product.variants.prices.amount",
  "product.variants.prices.currency_code",
  "product.variants.prices.price_list_id",
  "product.variants.prices.rules_count",
  "product.variants.options.value",
  "product.variants.inventory_items.inventory_item_id",
]

/**
 * GET /seller/v1/products/:id, with variants, prices and stock at the
 * seller's location. Another seller's product is a 404, never a 403, so ids
 * can't be probed.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: SellerProductLink.entryPoint,
    fields: DETAIL_FIELDS,
    filters: { seller_id: sellerId, product_id: req.params.id },
  })
  if (!data[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  const product = data[0].product as Record<string, any>
  const itemIds = (product.variants ?? []).flatMap((v: any) => (v.inventory_items ?? []).map((i: any) => i.inventory_item_id))
  const locationId = await findSellerStockLocation(req.scope, sellerId)
  const levels =
    itemIds.length && locationId
      ? await req.scope.resolve(Modules.INVENTORY).listInventoryLevels({ inventory_item_id: itemIds, location_id: locationId })
      : []
  for (const v of product.variants ?? []) {
    // The seller's own prices; sales run by the admin (price lists) aren't theirs to edit.
    v.prices = (v.prices ?? []).filter(isBasePrice).map((p: { amount: number; currency_code: string }) => ({ amount: p.amount, currency_code: p.currency_code }))
    const itemId = v.inventory_items?.[0]?.inventory_item_id
    const level = levels.find((l: { inventory_item_id: string }) => l.inventory_item_id === itemId)
    v.stock = level ? { stocked: level.stocked_quantity, reserved: level.reserved_quantity } : { stocked: 0, reserved: 0 }
    delete v.inventory_items
  }
  res.json({ product })
}

/** POST /seller/v1/products/:id: change name, subtitle, description or category. A live product goes back to review. */
export async function POST(req: AuthenticatedMedusaRequest<SellerUpdateProductType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await updateSellerProductWorkflow(req.scope).run({
    input: { seller_id: sellerId, seller_user_id: sellerUserId, product_id: req.params.id, update: req.validatedBody },
  })
  res.json({ product: { id: req.params.id }, back_to_review: result.back_to_review })
}

/** DELETE /seller/v1/products/:id: remove a product that isn't live or waiting for review. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["listing.status"],
    filters: { id: req.params.id },
  })
  const status = data[0]?.listing?.status
  if (status === "live" || status === "pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Take the product off sale first, then delete it.")
  }
  await deleteProductsWorkflow(req.scope).run({ input: { ids: [req.params.id] } })
  res.json({ id: req.params.id, deleted: true })
}
