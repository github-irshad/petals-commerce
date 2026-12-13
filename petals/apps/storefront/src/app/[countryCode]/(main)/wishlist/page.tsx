import { EmptyState } from "@modules/ui"

export const metadata = { title: "Wishlist · Selected by Mike", robots: { index: false } }

/** Placeholder until the wishlist is built (Sprint 3, #165). */
export default async function WishlistPage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-16 sm:px-8">
      <EmptyState label="Wishlist" title="Save the pieces you love" primary={{ label: "Keep browsing", href: `/${countryCode}` }}>
        Your wishlist is coming soon. You&apos;ll be able to save products and come back to them from any device.
      </EmptyState>
    </div>
  )
}
