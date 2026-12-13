import { ErrorState } from "@modules/ui"
import { getCatalogue } from "@lib/seller/catalogue"
import { getOnboarding } from "@lib/seller/session"
import { AddProductForm, type Prefill } from "@modules/seller/components/add-product-form"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"

export const metadata = { title: "Add product · Seller Centre" }

/** Add a product (board #109). Label details start from the seller's own business details. */
export default async function NewProductPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const [catalogue, onboarding] = await Promise.all([getCatalogue(), getOnboarding()])
  const o = onboarding.state === "ok" ? onboarding.onboarding : null
  const reg = o?.registered_address ?? o?.pickup_address
  const address = reg ? [reg.address_1, reg.address_2, reg.city, `${reg.state} ${reg.pincode}`].filter(Boolean).join(", ") : ""
  const care = o?.documents.grievance_contact
  const prefill: Prefill = {
    legal_name: o?.business?.legal_name || o?.business?.display_name || "",
    address,
    care: { name: care?.name ?? "", phone: care?.phone ?? "", email: care?.email ?? "", address },
  }
  return (
    <SellerAppGate countryCode={countryCode}>
      {catalogue ? (
        <AddProductForm catalogue={catalogue} prefill={prefill} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/products/new` }}>We couldn&apos;t load the categories. Please try again.</ErrorState>
      )}
    </SellerAppGate>
  )
}
