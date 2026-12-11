import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import SellerModule from "../modules/seller"

// One seller has many products; each product belongs to one seller (backend-schema §3.3).
export default defineLink(SellerModule.linkable.seller, {
  linkable: ProductModule.linkable.product,
  isList: true,
})
