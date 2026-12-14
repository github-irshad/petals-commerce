import { NoResultsState, ProductCard, ProductGrid, ProductGridItem, type ProductCardData } from "@modules/ui"

/**
 * No results for a search (board #147, design canvas "States · No results"):
 * the kit's NoResultsState with "Try:" suggestions and a way to tell us what
 * they're after, then "Meanwhile, Mike's picks".
 */
export function SearchNoResults({
  query,
  countryCode,
  suggestions,
  picks,
}: {
  query: string
  countryCode: string
  suggestions: { label: string; href: string }[]
  picks: ProductCardData[]
}) {
  return (
    <div className="flex flex-col gap-12">
      <NoResultsState
        query={query}
        suggestions={suggestions}
        // Until "Request a product" (#95) has its own form, the request goes to Contact.
        primary={{ label: "Request a product", href: `/${countryCode}/contact` }}
        secondary={{ label: "Browse everything", href: `/${countryCode}/store` }}
        headingLevel={2}
      />
      {picks.length > 0 && (
        <section aria-labelledby="meanwhile" className="flex flex-col gap-6">
          <h2 id="meanwhile" className="text-label uppercase">
            Meanwhile, Mike&apos;s picks
          </h2>
          <ProductGrid label="Mike's picks">
            {picks.map((p) => (
              <ProductGridItem key={p.href}>
                <ProductCard product={p} wishlistHref={`/${countryCode}/wishlist`} />
              </ProductGridItem>
            ))}
          </ProductGrid>
        </section>
      )}
    </div>
  )
}
