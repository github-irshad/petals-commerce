import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Container, Heading } from "@medusajs/ui"
import { ReviewPanel } from "../components/review-panel"

/** Review status, actions and history on each product's page (board #105). */
const ProductReviewStatus = ({ data }: DetailWidgetProps<AdminProduct>) => (
  <Container className="flex flex-col gap-y-4 px-6 py-4">
    <Heading level="h2">Review</Heading>
    <ReviewPanel productId={data.id} />
  </Container>
)

export const config = defineWidgetConfig({
  id: "sbm-product-review-status",
  zone: "product.details.side",
})

export default ProductReviewStatus
