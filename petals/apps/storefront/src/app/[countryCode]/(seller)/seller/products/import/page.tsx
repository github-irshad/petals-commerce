import { ErrorState } from "@modules/ui"
import { getCatalogue } from "@lib/seller/catalogue"
import { BulkUpload } from "@modules/seller/components/bulk-upload"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { getSellerHelp } from "@lib/seller/help"
import { PageFaqs } from "@modules/seller/components/help"

export const metadata = { title: "Bulk upload · Seller Centre" }

/** Bulk product upload from a CSV template (board #111). */
export default async function BulkUploadPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const [catalogue, help] = await Promise.all([getCatalogue(), getSellerHelp("bulk-upload")])
  return (
    <SellerAppGate countryCode={countryCode}>
      {catalogue ? (
        <BulkUpload categories={catalogue.categories.filter((c) => c.attribute_set)} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/products/import` }}>We couldn&apos;t load the categories. Please try again.</ErrorState>
      )}
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}
