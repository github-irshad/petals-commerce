import { getBrandConfig } from "@lib/data/brand-config"
import { metadataFor } from "@lib/util/seo"
import { STORE_NAME } from "@lib/util/site"
import { BusinessDetails } from "@modules/help/business-details"
import { GrievanceOfficer } from "@modules/help/grievance-officer"
import { StillNeedHelp } from "@modules/help/help-home"

export const dynamic = "force-static"
export const revalidate = 60

export const generateMetadata = metadataFor({
  title: "Contact us",
  description: `How to reach ${STORE_NAME} about an order, a delivery or a return, and who runs the shop.`,
  path: "/contact",
})

/** Contact page (EC-282): customer care, the grievance officer and who runs the shop, all from brand settings. */
export default async function ContactPage() {
  const brand = await getBrandConfig()
  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-12 px-4 pb-14 pt-8 sm:px-8 sm:pb-16 sm:pt-12 lg:pb-24" data-testid="contact-page">
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-label uppercase text-ink-muted">Customer care</p>
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">Contact us</h1>
        <p className="m-0 max-w-[640px] text-body text-ink-muted">Questions about an order, a delivery or a return? Tell us the order number and we can help faster.</p>
      </div>
      <StillNeedHelp brand={brand} title="Ways to reach us" showContactLink={false} />
      <GrievanceOfficer brand={brand} />
      <BusinessDetails brand={brand} />
    </div>
  )
}
