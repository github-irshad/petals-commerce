import { redirect } from "next/navigation"
import { getSellerToken } from "@lib/seller/session"
import { SignInForm } from "@modules/seller/components/auth-forms"
import { Note } from "@modules/seller/components/form-bits"
import { SellerShell } from "@modules/seller/components/seller-shell"

export const metadata = { title: "Sign in · Seller Centre" }

export default async function SellerLogin({
  params,
  searchParams,
}: {
  params: Promise<{ countryCode: string }>
  searchParams: Promise<{ expired?: string }>
}) {
  const { countryCode } = await params
  const { expired } = await searchParams
  if (!expired && (await getSellerToken())) redirect(`/${countryCode}/seller/onboarding`)
  return (
    <SellerShell>
      <div className="mx-auto flex max-w-[460px] flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-label uppercase text-ink-muted">Seller Centre</p>
          <h1 className="font-display text-heading">Sign in</h1>
        </div>
        {expired && <Note>You were signed out. Sign in again to carry on; your application is saved.</Note>}
        <div className="border border-line bg-surface-0 p-5 sm:p-7">
          <SignInForm />
        </div>
      </div>
    </SellerShell>
  )
}
