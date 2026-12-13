import { redirect } from "next/navigation"
import { getOnboarding } from "@lib/seller/session"

const TRADING = new Set(["approved", "restricted", "paused"])

/** /seller: approved sellers go to their dashboard, everyone else to their application. */
export default async function SellerHome({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const r = await getOnboarding()
  if (r.state === "signed-out") redirect(`/${countryCode}/seller/login`)
  if (r.state === "ok" && TRADING.has(r.onboarding.status) && r.onboarding.email_verified !== false) redirect(`/${countryCode}/seller/dashboard`)
  redirect(`/${countryCode}/seller/onboarding`)
}
