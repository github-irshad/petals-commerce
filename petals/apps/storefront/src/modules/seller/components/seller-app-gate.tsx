import { redirect } from "next/navigation"
import { ReactNode } from "react"
import { ErrorState, NoAccessState, StatePanel } from "@modules/ui"
import { backend, getOnboarding, getSellerToken } from "@lib/seller/session"
import { SellerAppShell } from "./seller-app-shell"
import { SellerShell } from "./seller-shell"

const TRADING = new Set(["approved", "restricted", "paused"])

/**
 * For the signed-in Seller Centre pages: only approved sellers get in;
 * anyone still applying goes to their application. Signed out → sign-in;
 * expired, no access and errors show a friendly state, never a blank page.
 */
export async function SellerAppGate({ countryCode, children }: { countryCode: string; children: ReactNode }) {
  const r = await getOnboarding()
  if (r.state === "signed-out") redirect(`/${countryCode}/seller/login`)
  if (r.state === "ok") {
    if (r.onboarding.email_verified === false) redirect(`/${countryCode}/seller/onboarding/verify-email`)
    if (!TRADING.has(r.onboarding.status)) redirect(`/${countryCode}/seller/onboarding`)
    const me = await backend<{ seller: { display_name: string; city: string | null } }>("/seller/v1/me", { token: await getSellerToken() })
    const name = me.ok ? me.data.seller.display_name : r.onboarding.business?.display_name
    const city = me.ok ? me.data.seller.city : r.onboarding.business?.city
    return <SellerAppShell seller={{ name: name || "Your shop", city: city ?? null }}>{children}</SellerAppShell>
  }
  return (
    <SellerShell>
      {r.state === "expired" ? (
        <StatePanel icon="clock" label="Session expired" title="You've been signed out." primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }}>
          For your security, Seller Centre signs you out after a while. Sign in again to carry on.
        </StatePanel>
      ) : r.state === "forbidden" ? (
        <NoAccessState primary={{ label: "Sign in with another account", href: `/${countryCode}/seller/login` }} secondary={{ label: "Back to home", href: `/${countryCode}` }} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/dashboard` }}>{r.message}</ErrorState>
      )}
    </SellerShell>
  )
}
