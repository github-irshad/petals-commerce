import { retrieveCustomer } from "@lib/data/customer"
import { listWishlist } from "@lib/data/wishlist"
import { buttonClasses, EmptyState, ErrorState, ProductCard, ProductGrid, ProductGridItem } from "@modules/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export const metadata = { title: "Wishlist · Selected by Mike", robots: { index: false } }

/** Wishlist (board #165, design: Account › Wishlist): saved products, newest first, with Move to bag. */
export default async function WishlistPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const customer = await retrieveCustomer().catch(() => null)
  const wrap = (children: React.ReactNode) => <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8 lg:py-14">{children}</div>

  if (!customer) {
    return wrap(
      <EmptyState label="Wishlist" title="Save the pieces you love" primary={{ label: "Sign in", href: `/${countryCode}/account` }} secondary={{ label: "Keep browsing", href: `/${countryCode}` }}>
        Sign in with your mobile number to keep a wishlist on every device. Tap the heart on any product to save it.
      </EmptyState>
    )
  }

  const page = await listWishlist(countryCode)
  if (!page) {
    return wrap(<ErrorState primary={{ label: "Try again", href: `/${countryCode}/wishlist` }} />)
  }
  if (!page.cards.length) {
    return wrap(
      <EmptyState label="Wishlist" title="Nothing saved yet" primary={{ label: "Keep browsing", href: `/${countryCode}` }}>
        Tap the heart on any product to save it here. Your wishlist stays on your account.
      </EmptyState>
    )
  }

  return wrap(
    <div className="flex flex-col gap-8" data-testid="wishlist-page">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-display text-[36px] font-semibold leading-[44px]">Wishlist</h1>
        <p className="text-[13px] leading-5 text-ink-muted">{page.count === 1 ? "1 product" : `${page.count} products`}</p>
      </div>
      <ProductGrid label="Saved products">
        {page.cards.map((p) => (
          <ProductGridItem key={p.id}>
            <div className="flex flex-col gap-3">
              <ProductCard product={p} sizes="(min-width: 1024px) 22vw, (min-width: 600px) 33vw, 50vw" />
              <LocalizedClientLink href={`/products/${p.href.split("/products/")[1]}?from=wishlist`} className={buttonClasses("primary", { fullWidth: true })}>
                Move to bag
              </LocalizedClientLink>
            </div>
          </ProductGridItem>
        ))}
      </ProductGrid>
      {page.count > page.cards.length && <p className="text-body-s text-ink-muted">Showing your {page.cards.length} newest saves.</p>}
    </div>
  )
}
