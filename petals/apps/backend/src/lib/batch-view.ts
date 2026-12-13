import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { STOCK_BATCH_MODULE } from "../modules/stock-batch"
import type StockBatchModuleService from "../modules/stock-batch/service"
import { getAttributeSetForProduct } from "./attributes"
import { monthsLeft, onSaleQuantity, type BatchRow } from "./batches"

/** A product's variants with their batches, in shipping order, for Seller Centre (#110). */
export async function productBatches(container: MedusaContainer, productId: string) {
  const [{ data }, set] = await Promise.all([
    container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: ["id", "title", "variants.id", "variants.title", "variants.variant_rank"], filters: { id: productId } }),
    getAttributeSetForProduct(container, productId),
  ])
  const rows = (await (container.resolve(STOCK_BATCH_MODULE) as StockBatchModuleService).listBatches({ product_id: productId })) as unknown as (BatchRow & {
    variant_id: string
    made_on: string
    best_before: string
  })[]
  const min = set?.min_shelf_life_months ?? 6
  const variants = [...((data[0]?.variants ?? []) as { id: string; title: string; variant_rank?: number }[])].sort((a, b) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0))
  return {
    product: { id: productId, title: (data[0] as { title?: string } | undefined)?.title ?? "" },
    tracks_batches: !!set?.tracks_batches,
    min_shelf_life_months: min,
    variants: variants.map((v) => {
      const mine = rows
        .filter((r) => r.variant_id === v.id)
        .sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime())
      const firstLive = mine.find((r) => r.status === "live" && r.quantity > 0)?.id
      return {
        id: v.id,
        title: v.title,
        on_sale: onSaleQuantity(mine),
        held_back: mine.filter((r) => r.status === "off_sale").reduce((n, r) => n + r.quantity, 0),
        batches: mine.map((r) => ({
          id: r.id,
          batch_number: r.batch_number,
          made_on: r.made_on,
          best_before: r.best_before,
          months_left: monthsLeft(r.expires_at),
          quantity: r.quantity,
          status: r.status,
          ships_next: r.id === firstLive,
        })),
      }
    }),
  }
}
