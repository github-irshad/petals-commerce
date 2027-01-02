import { metadataFor } from "@lib/util/seo"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { SORTS } from "@modules/catalogue/listing"

export const generateMetadata = metadataFor({
  title: "How products are ordered",
  description: "What decides the order of products in our lists and in search. Sellers can't pay for a higher place.",
  path: "/how-products-are-ordered",
})

/*
 * EC-284, E-Commerce Rules 5(3)(f): the main reasons, most important first.
 * This must say what `ORDER` in apps/backend/src/lib/store-listing.ts does.
 * Change both together. If anyone can ever pay for a place, rule 4(12) also
 * needs a clear "Sponsored" label on those products.
 */
const REASONS: Record<(typeof SORTS)[number]["value"], string[]> = {
  featured: ["Mike's picks come first. Mike chooses them himself.", "After that, the products added most recently come first. The same goes within Mike's picks."],
  newest: ["The products added most recently come first. Nothing else counts."],
  price_asc: ["The lowest price comes first. For a product with several sizes or shades we use its lowest price, with any sale counted.", "Products without a price come last."],
  price_desc: ["The highest price comes first. For a product with several sizes or shades we use its lowest price, with any sale counted.", "Products without a price come last."],
}

export default function HowProductsAreOrderedPage() {
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-10 px-4 py-12 sm:px-8 lg:py-16">
      <div className="flex flex-col gap-4">
        <p className="text-label uppercase text-ink-muted">Shopping here</p>
        <h1 className="font-display text-display-l-phone sm:text-display-l">How products are ordered</h1>
        <p className="text-body-l text-ink-muted">
          You choose the order with Sort by. It works the same in every category; search adds one reason, explained at the end. The reasons below are listed from most to least important.
        </p>
      </div>
      <dl className="flex flex-col divide-y divide-line border-y border-line">
        {SORTS.map((s) => (
          <div key={s.value} className="flex flex-col gap-1.5 py-6">
            <dt className="text-[16px] font-semibold leading-6">
              {s.label}
              {s.value === "featured" && <span className="font-normal text-ink-muted"> (what you see first)</span>}
            </dt>
            <dd>
              {REASONS[s.value].length === 1 ? (
                <p className="text-body text-ink-muted">{REASONS[s.value][0]}</p>
              ) : (
                <ol className="list-decimal pl-5 text-body text-ink-muted">
                  {REASONS[s.value].map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ol>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-3">
        <h2 className="text-[16px] font-semibold leading-6">What never changes the order</h2>
        <p className="text-body text-ink-muted">
          Sellers can&apos;t pay for a higher place. We don&apos;t rank sellers: who sells a product, what we earn from it and what you looked at before make no difference.
        </p>
        <p className="text-body text-ink-muted">Search shows the products that have all your words in their name, description, brand or category. In Mike&apos;s order, products with your words in their name come first; after that, and with every other choice, the order is the same as in our lists. If no product has a word you typed, we look for the closest word we do have. Filters only hide products; they don&apos;t move any up.</p>
      </div>
      <LocalizedClientLink href="/how-mike-selects" className="self-start text-body underline underline-offset-2">
        How Mike selects
      </LocalizedClientLink>
    </div>
  )
}
