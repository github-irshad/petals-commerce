import OrderModule from "@medusajs/medusa/order"
import { defineLink } from "@medusajs/framework/utils"
import OrderGroupModule from "../modules/order-group"

// One checkout groups one Medusa order per seller (ADR-004, ADR-007).
export default defineLink(OrderGroupModule.linkable.orderGroup, {
  linkable: OrderModule.linkable.order,
  isList: true,
})
