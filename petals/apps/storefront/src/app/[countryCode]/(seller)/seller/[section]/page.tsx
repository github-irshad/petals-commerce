import { notFound } from "next/navigation"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { EmptyState } from "@modules/ui"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { SELLER_SECTIONS } from "@modules/seller/components/seller-nav"
import { SignOutButton } from "@modules/seller/components/sign-out-button"

/** What each section will hold; shown until it's built (Seller S2 to S5). */
const SOON: Record<string, string> = {
  orders: "New orders to accept, packing slips and shipping labels will be here once shoppers can order from you.",
  products: "Your product list with stock and prices, and the add-product form, are coming in the next update.",
  returns: "Return requests from shoppers, with photos and your reply, will be here once orders start.",
  payouts: "Payouts after each return window, with fees, GST and TCS, will be here once you have orders.",
  performance: "Late dispatch, cancellations and customer replies will be tracked here once orders start.",
  settings: "Your business details, pickup address, bank account and email preferences will be editable here soon.",
  help: "Guides and answers for sellers are on their way. For now, write to seller support.",
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params
  const s = SELLER_SECTIONS.find((x) => x.key === section)
  return { title: `${s?.label ?? "More"} · Seller Centre` }
}

export default async function SellerSectionPage({ params }: { params: Promise<{ countryCode: string; section: string }> }) {
  const { countryCode, section } = await params
  if (section === "more") {
    return (
      <SellerAppGate countryCode={countryCode}>
        <div className="flex max-w-xl flex-col gap-5">
          <h1 className="font-display text-display-l-phone sm:text-display-l">More</h1>
          <ul className="border border-line bg-surface-0">
            {SELLER_SECTIONS.filter((s) => ["payouts", "performance", "settings", "help"].includes(s.key)).map((s) => (
              <li key={s.key} className="border-b border-line last:border-b-0">
                <LocalizedClientLink href={s.href} className="flex min-h-12 items-center justify-between px-4 text-[14px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                  {s.label}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </LocalizedClientLink>
              </li>
            ))}
          </ul>
          <div className="self-start bg-band px-2">
            <SignOutButton />
          </div>
        </div>
      </SellerAppGate>
    )
  }
  const s = SELLER_SECTIONS.find((x) => x.key === section)
  if (!s || s.built) notFound()
  return (
    <SellerAppGate countryCode={countryCode}>
      <EmptyState label={s.label} title="Coming soon" primary={{ label: "Back to dashboard", href: `/${countryCode}/seller/dashboard` }}>
        {SOON[s.key]}
      </EmptyState>
    </SellerAppGate>
  )
}
