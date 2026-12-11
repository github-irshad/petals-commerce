import StockLocationModule from "@medusajs/medusa/stock-location"
import { defineLink } from "@medusajs/framework/utils"
import SellerModule from "../modules/seller"

// One seller has many stock-locations; each stock-location belongs to one seller (backend-schema §3.3).
export default defineLink(SellerModule.linkable.seller, {
  linkable: StockLocationModule.linkable.stockLocation,
  isList: true,
})
