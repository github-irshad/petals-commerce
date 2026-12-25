import OrderModule from "@medusajs/medusa/order"
import { defineLink } from "@medusajs/framework/utils"
import InvoicingModule from "../modules/invoicing"

// A seller order's GST invoice (#90), by the invoice's order_id. Read-only: no link table.
export default defineLink(
  { linkable: OrderModule.linkable.order, field: "id" },
  { ...InvoicingModule.linkable.invoice.id, primaryKey: "order_id" },
  { readOnly: true }
)
