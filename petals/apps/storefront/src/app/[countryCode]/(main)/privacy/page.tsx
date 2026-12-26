import { metadataFor } from "@lib/util/seo"
import { STORE_NAME } from "@lib/util/site"
import { PlaceholderNotice, PolicyPage } from "@modules/policies/templates"

export const dynamic = "force-static"
export const revalidate = 60

export const generateMetadata = metadataFor({
  title: "Privacy policy",
  description: `What personal data ${STORE_NAME} collects, why, and what you can ask us to do with it.`,
  path: "/privacy",
})

export default function PrivacyPage() {
  return (
    <PolicyPage title="Privacy policy">
      <PlaceholderNotice />
      <p>
        {STORE_NAME} collects the information you provide at checkout, such as
        your name, email address and shipping address, to process and deliver
        your order.
      </p>
      <p>
        Payment details are handled by our payment provider and are not stored
        by the store. Cookies are used to keep your cart and sign-in session.
      </p>
    </PolicyPage>
  )
}
