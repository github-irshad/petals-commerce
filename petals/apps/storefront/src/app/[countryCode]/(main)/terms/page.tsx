import { metadataFor } from "@lib/util/seo"
import { STORE_NAME } from "@lib/util/site"
import { PlaceholderNotice, PolicyPage } from "@modules/policies/templates"

export const dynamic = "force-static"
export const revalidate = 60

export const generateMetadata = metadataFor({
  title: "Terms of service",
  description: `The terms that apply when you shop on ${STORE_NAME}.`,
  path: "/terms",
})

export default function TermsPage() {
  return (
    <PolicyPage title="Terms of service">
      <PlaceholderNotice />
      <p>
        By placing an order with {STORE_NAME} you agree to these terms. Prices,
        product availability and shipping options are shown on the product
        pages and at checkout, and may change without notice.
      </p>
      <p>
        Orders are confirmed by email once payment is received. Returns and
        refunds are handled according to our return policy.
      </p>
    </PolicyPage>
  )
}
