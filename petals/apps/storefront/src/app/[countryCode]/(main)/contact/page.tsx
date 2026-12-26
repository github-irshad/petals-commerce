import { metadataFor } from "@lib/util/seo"
import { STORE_NAME } from "@lib/util/site"
import { PlaceholderNotice, PolicyPage } from "@modules/policies/templates"

export const dynamic = "force-static"
export const revalidate = 60

export const generateMetadata = metadataFor({
  title: "Contact us",
  description: `How to reach ${STORE_NAME} about an order, a delivery or a return.`,
  path: "/contact",
})

export default function ContactPage() {
  return (
    <PolicyPage title="Contact">
      <PlaceholderNotice />
      <p>
        Questions about an order, shipping or returns? Contact {STORE_NAME}{" "}
        customer service and include your order number.
      </p>
    </PolicyPage>
  )
}
