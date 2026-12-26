import { redirect } from "next/navigation"
import { pageMetadata } from "@lib/util/seo"
import { getSellerToken } from "@lib/seller/session"
import { SignUpForm } from "@modules/seller/components/auth-forms"
import { SellerShell } from "@modules/seller/components/seller-shell"

/** The one Seller Centre page that anyone may find in search. */
export async function generateMetadata({ params }: { params: Promise<{ countryCode: string }> }) {
  return {
    ...pageMetadata({
      title: "Sell with us",
      description: "Apply to sell fashion, footwear, bags or beauty on Selected by Mike. Every seller is verified and every product is hand-picked.",
      countryCode: (await params).countryCode,
      path: "/seller/join",
    }),
    robots: { index: true, follow: true },
  }
}

export default async function SellerJoin({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  if (await getSellerToken()) redirect(`/${countryCode}/seller/onboarding`)
  return (
    <SellerShell>
      <div className="mx-auto flex max-w-[560px] flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-label uppercase text-ink-muted">Sell with us</p>
          <h1 className="font-display text-heading">Apply to sell on Selected by Mike</h1>
          <p className="text-body text-ink-muted">
            Every seller is reviewed before listing. Create your account, then tell us about your business in five short steps. You can stop and come back any time.
          </p>
        </div>
        <div className="border border-line bg-surface-0 p-5 sm:p-7">
          <SignUpForm />
        </div>
      </div>
    </SellerShell>
  )
}
