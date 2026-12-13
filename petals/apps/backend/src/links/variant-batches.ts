import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import StockBatchModule from "../modules/stock-batch"

// A variant's batches (#110), by the batch's variant_id. Read-only: no link table.
export default defineLink(
  { linkable: ProductModule.linkable.productVariant, field: "id" },
  { ...StockBatchModule.linkable.batch.id, primaryKey: "variant_id", isList: true },
  { readOnly: true }
)
