import { ErrorState } from "@modules/ui"
import { getDashboard } from "@lib/seller/dashboard"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { getSellerHelp } from "@lib/seller/help"
import { PageFaqs } from "@modules/seller/components/help"
import { SellerDashboard } from "@modules/seller/components/seller-dashboard"

export const metadata = { title: "Dashboard · Seller Centre" }

export default async function DashboardPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const [r, help] = await Promise.all([getDashboard(), getSellerHelp("dashboard")])
  return (
    <SellerAppGate countryCode={countryCode}>
      {r.state === "ok" ? (
        <SellerDashboard d={r.dashboard} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/dashboard` }}>
          {r.state === "error" ? r.message : "We couldn't load your dashboard. Please try again."}
        </ErrorState>
      )}
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}
