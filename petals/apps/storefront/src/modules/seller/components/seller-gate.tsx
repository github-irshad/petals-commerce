import { redirect } from "next/navigation"
import { ReactNode } from "react"
import { ErrorState, NoAccessState, StatePanel } from "@modules/ui"
import { getOnboarding, type OnboardingResult } from "@lib/seller/session"
import type { Onboarding } from "@lib/seller/types"
import { SellerShell } from "./seller-shell"

/**
 * Loads the signed-in seller's application and renders the right state when
 * it can't: signed out → sign-in page, session expired, no access, or a
 * friendly error. Never a blank screen or a raw error.
 */
export async function SellerGate({
  countryCode,
  children,
  result,
}: {
  countryCode: string
  children: (o: Onboarding) => ReactNode
  /** Already loaded by the page (to redirect before rendering) */
  result?: OnboardingResult
}) {
  const r = result ?? (await getOnboarding())
  if (r.state === "signed-out") redirect(`/${countryCode}/seller/login`)
  if (r.state === "ok") return <SellerShell signedIn>{children(r.onboarding)}</SellerShell>
  return (
    <SellerShell>
      {r.state === "expired" ? (
        <StatePanel
          icon="clock"
          label="Session expired"
          title="You've been signed out."
          primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }}
        >
          For your security, Seller Centre signs you out after a while. Your application is saved; sign in again to carry on.
        </StatePanel>
      ) : r.state === "forbidden" ? (
        <NoAccessState primary={{ label: "Sign in with another account", href: `/${countryCode}/seller/login` }} secondary={{ label: "Back to home", href: `/${countryCode}` }} />
      ) : (
        <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/onboarding` }}>{r.message}</ErrorState>
      )}
    </SellerShell>
  )
}
