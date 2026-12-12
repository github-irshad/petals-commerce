import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Button, Container, Text } from "@medusajs/ui"
import { Link } from "react-router-dom"

/** Points to the seller-aware create page; the stock Create asks for a seller it can't set (board #192). */
const ProductListSellerNote = () => (
  <Container className="flex items-center justify-between gap-x-4 px-6 py-4">
    <Text size="small" className="text-ui-fg-subtle">
      Every product belongs to a seller. Use "Add for a seller" to create one; the Create button here can't pick a seller.
    </Text>
    <Button size="small" asChild>
      <Link to="/seller-products/new">Add for a seller</Link>
    </Button>
  </Container>
)

export const config = defineWidgetConfig({ id: "sbm-product-list-seller-note", zone: "product.list" })

export default ProductListSellerNote
