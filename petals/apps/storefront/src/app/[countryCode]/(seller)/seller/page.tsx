import { redirect } from "next/navigation"

export default async function SellerHome({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  redirect(`/${countryCode}/seller/onboarding`)
}
