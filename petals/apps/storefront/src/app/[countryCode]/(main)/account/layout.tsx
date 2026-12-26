import type { Metadata } from "next"
import { hadSession } from "@lib/data/cookies"
import { retrieveCustomer } from "@lib/data/customer"
import { signInAgain } from "@lib/data/account-session"
import AccountLayout from "@modules/account/templates/account-layout"
import { Button } from "@modules/ui/components/button"
import { SessionExpiredState } from "@modules/ui/components/states"

/** Personal pages: never in search results. */
export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function AccountPageLayout({
  dashboard,
  login,
  params,
}: {
  dashboard?: React.ReactNode
  login?: React.ReactNode
  params: Promise<{ countryCode: string }>
}) {
  const { countryCode } = await params
  const customer = await retrieveCustomer().catch(() => null)

  // Was signed in, but the session is gone or no longer works (idle for 30
  // minutes, signed out on another device, account deleted): say so instead
  // of silently showing sign-in.
  if (!customer && (await hadSession())) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-8" data-testid="account-session-expired">
        <SessionExpiredState
          primary={
            <form action={signInAgain.bind(null, countryCode)}>
              <Button type="submit">Sign in again</Button>
            </form>
          }
        />
      </div>
    )
  }

  return <AccountLayout customer={customer}>{customer ? dashboard : login}</AccountLayout>
}
