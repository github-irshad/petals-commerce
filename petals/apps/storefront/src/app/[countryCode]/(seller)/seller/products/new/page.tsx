import { EmptyState } from "@modules/ui"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"

export const metadata = { title: "Add product · Seller Centre" }

/** The add-product form arrives with board #109. */
export default async function NewProductPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  return (
    <SellerAppGate countryCode={countryCode}>
      <EmptyState label="Add product" title="Coming in the next update" primary={{ label: "Back to products", href: `/${countryCode}/seller/products` }}>
        The add-product form, with the right fields for each category, is on its way.
      </EmptyState>
    </SellerAppGate>
  )
}
