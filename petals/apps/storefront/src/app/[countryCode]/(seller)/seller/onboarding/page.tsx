import { redirect } from "next/navigation"
import { getOnboarding } from "@lib/seller/session"
import { ApplicationOverview } from "@modules/seller/components/application-overview"
import { SellerGate } from "@modules/seller/components/seller-gate"

export const metadata = { title: "Your application · Seller Centre" }

export default async function OnboardingOverview({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const result = await getOnboarding()
  if (result.state === "ok" && result.onboarding.email_verified === false) redirect(`/${countryCode}/seller/onboarding/verify-email`)
  return (
    <SellerGate countryCode={countryCode} result={result}>
      {(o) => <ApplicationOverview onboarding={o} />}
    </SellerGate>
  )
}
