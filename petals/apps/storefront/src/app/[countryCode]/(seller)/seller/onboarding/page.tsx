import { ApplicationOverview } from "@modules/seller/components/application-overview"
import { SellerGate } from "@modules/seller/components/seller-gate"

export const metadata = { title: "Your application · Seller Centre" }

export default async function OnboardingOverview({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  return <SellerGate countryCode={countryCode}>{(o) => <ApplicationOverview onboarding={o} />}</SellerGate>
}
