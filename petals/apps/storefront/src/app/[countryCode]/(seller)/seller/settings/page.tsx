import { getDispatchSettings } from "@lib/seller/dispatch"
import { DispatchSettingsForm } from "@modules/seller/components/dispatch-settings-form"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { ErrorState, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Settings · Seller Centre" }

/** Seller Centre settings (design canvas "Settings"): working days, packing time, holidays and vacation (#116). */
export default async function SellerSettingsPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const r = await getDispatchSettings()
  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[880px] flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-display-l-phone sm:text-display-l">Settings</h1>
          <p className="text-body-s text-ink-muted">These set each order&apos;s dispatch deadline and the delivery dates shoppers see.</p>
        </div>
        {r.state === "expired" ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/settings` }}>{r.message}</ErrorState>
        ) : (
          <DispatchSettingsForm initial={r.data} />
        )}
      </div>
    </SellerAppGate>
  )
}
