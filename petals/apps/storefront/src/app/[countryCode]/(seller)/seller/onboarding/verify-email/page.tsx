import { redirect } from "next/navigation"
import { getOnboarding } from "@lib/seller/session"
import { SellerGate } from "@modules/seller/components/seller-gate"
import { VerifyEmailForm } from "@modules/seller/components/verify-email-form"

export const metadata = { title: "Confirm your email · Seller Centre" }

export default async function VerifyEmail({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const result = await getOnboarding()
  if (result.state === "ok" && result.onboarding.email_verified !== false) redirect(`/${countryCode}/seller/onboarding`)
  return (
    <SellerGate countryCode={countryCode} result={result}>
      {(o) => (
        <div className="mx-auto flex max-w-[460px] flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p className="text-label uppercase text-ink-muted">Sell with us · Confirm your email</p>
            <h1 className="font-display text-heading">Check your inbox</h1>
            <p className="text-body text-ink-muted">
              To keep your account safe, confirm that {o.email ?? "this email"} is yours before you carry on.
            </p>
          </div>
          <div className="border border-line bg-surface-0 p-5 sm:p-7">
            <VerifyEmailForm email={o.email ?? "your email"} />
          </div>
        </div>
      )}
    </SellerGate>
  )
}
