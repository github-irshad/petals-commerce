import { getBrandConfig } from "@lib/data/brand-config"
import { getSellerHelp } from "@lib/seller/help"
import { FaqList } from "@modules/seller/components/help"
import { HelpSearch } from "@modules/seller/components/help-search"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"

export const metadata = { title: "Help · Seller Centre" }

// Groups, in Seller Centre order. FAQs tagged with several pages show under the first.
const GROUPS: [string, string][] = [
  ["dashboard", "Getting paid"],
  ["products", "Products and review"],
  ["add-product", "Adding a product"],
  ["bulk-upload", "Bulk upload"],
  ["batches", "Batches and expiry"],
  ["orders", "Orders"],
  ["returns", "Returns"],
  ["payouts", "Payouts"],
  ["settings", "Settings"],
  ["help", "Other questions"],
]

/** Seller Centre → Help (board #112): search, every question by topic, and how to reach support. */
export default async function SellerHelpPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const [help, brand] = await Promise.all([getSellerHelp(), getBrandConfig()])
  const seen = new Set<string>()
  const groups = GROUPS.map(([page, title]) => {
    const faqs = help.faqs.filter((f) => !seen.has(f.id) && f.pages.includes(page))
    faqs.forEach((f) => seen.add(f.id))
    return { page, title, faqs }
  }).filter((g) => g.faqs.length)
  const email = brand?.support_email ?? null

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[920px] flex-col gap-8">
        <div className="flex flex-col gap-1">
          <p className="text-label uppercase text-ink-muted">Seller Centre</p>
          <h1 className="font-display text-display-l-phone sm:text-display-l">How can we help?</h1>
        </div>
        <HelpSearch supportEmail={email} />
        {groups.length ? (
          groups.map((g) => (
            <section key={g.page} aria-labelledby={`h-${g.page}`} className="flex flex-col gap-2">
              <h2 id={`h-${g.page}`} className="text-label uppercase">
                {g.title}
              </h2>
              <FaqList faqs={g.faqs} headingLevel={3} />
            </section>
          ))
        ) : (
          <p className="text-body-s text-ink-muted">Answers to common questions will be here soon.</p>
        )}
        <section aria-labelledby="h-support" className="flex flex-col gap-2 border border-line bg-surface-0 p-4 sm:p-6">
          <h2 id="h-support" className="text-label uppercase">
            Still need help?
          </h2>
          <p className="text-body-s text-ink-muted">Write to seller support with your question and, if it&apos;s about a product or order, its name or number.</p>
          {email ? (
            <a href={`mailto:${email}?subject=${encodeURIComponent("Seller Centre question")}`} className="min-h-11 self-start content-center text-body-s font-medium underline underline-offset-2">
              {email}
            </a>
          ) : (
            <p className="text-body-s">Seller support contact will be shown here soon.</p>
          )}
        </section>
      </div>
    </SellerAppGate>
  )
}
