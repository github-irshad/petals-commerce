import type { Metadata } from "next"
import { notFound } from "next/navigation"
import {
  Button,
  CapsLabel,
  EmptyState,
  ErrorState,
  MikesPickBadge,
  NoAccessState,
  NoResultsState,
  NotFoundState,
  Price,
  ProductCard,
  ProductGrid,
  ProductGridItem,
  ProductGridSkeleton,
  ServiceUnavailableState,
  SessionExpiredState,
  SuccessState,
} from "@modules/ui"
import { FormDemo, NetworkDemo } from "./demos"

export const metadata: Metadata = {
  title: "UI kit",
  robots: { index: false, follow: false },
}

/**
 * Development-only preview of the shared UI kit and every UI state.
 * Check it at 360, 393, 412, 690, 820, 1180 and 1440 px. Not served in production.
 */
export default function UiKitPage() {
  if (process.env.NODE_ENV === "production") {
    notFound()
  }

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 lg:px-12">
      <header className="mb-16">
        <CapsLabel>Selected by Mike</CapsLabel>
        <h1 className="font-display text-display-xl-phone sm:text-display-xl">UI kit</h1>
        <p className="mt-2 text-body-l text-ink-muted">
          Shared components and the ten UI states. Development only.
        </p>
      </header>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-4">
          <Button>Add to bag</Button>
          <Button variant="outline">Wishlist</Button>
          <Button variant="link">Shop the edit</Button>
          <Button disabled>Sold out</Button>
          <Button pending pendingLabel="Adding…">Add to bag</Button>
        </div>
        <div className="mt-6 bg-band p-8">
          <Button variant="inverse">Read the story</Button>
        </div>
      </Section>

      <Section title="Type, price and badge">
        <CapsLabel>New in</CapsLabel>
        <p className="font-display text-heading">Why Mike picked it</p>
        <p className="text-body">Full-grain leather, hand-stitched handles.</p>
        <div className="mt-4 flex flex-wrap items-center gap-6">
          <Price amount={2490} />
          <Price amount={124900} />
          <Price amount={1990} originalAmount={2490} />
          <MikesPickBadge />
        </div>
      </Section>

      <Section title="9 · Inline form validation">
        <FormDemo />
      </Section>

      <Section title="Product card and grid (#152)">
        <ProductGrid label="Sample products">
          {[
            { href: "#", title: "Full-grain leather tote", brand: "Hidesign", category: "Bags", why_picked: "The one tote you'll actually keep.", is_mikes_pick: true, price: 4490, thumbnail: null },
            { href: "#", title: "Suede derby, tan", brand: "Kochi Looms", category: "Footwear", price: 3490, original_price: 3990, thumbnail: null },
            { href: "#", title: "Kumkumadi face oil, 30 ml", category: "Skin care", why_picked: "Saffron that actually works.", price: 1450, thumbnail: null },
            { href: "#", title: "Linen shirt, indigo", brand: "Fabindia", category: "Men's wear", price: null, thumbnail: null },
          ].map((p) => (
            <ProductGridItem key={p.title}>
              <ProductCard product={p} wishlistHref="#" />
            </ProductGridItem>
          ))}
        </ProductGrid>
      </Section>

      <Section title="2 · Loading (skeletons)">
        <ProductGridSkeleton count={4} />
      </Section>

      <Section title="4 · No internet and 5 · Slow network">
        <NetworkDemo />
      </Section>

      <Section title="1 · Empty">
        <EmptyState
          label="Your bag"
          title="Your bag is empty."
          signed
          primary={{ label: "See Mike's picks", href: "/" }}
          secondary={{ label: "Open wishlist", href: "/account/wishlist" }}
        >
          Start with this week&apos;s picks: a short list, chosen one by one.
        </EmptyState>
      </Section>

      <Section title="3 · Error">
        <ErrorState />
      </Section>

      <Section title="404 · Not found">
        <NotFoundState />
      </Section>

      <Section title="503 · Service unavailable">
        <ServiceUnavailableState supportEmail="[support email]" />
      </Section>

      <Section title="6 · No results">
        <NoResultsState
          query="silk saree"
          suggestions={[
            { label: "Sarees", href: "/store?q=saree" },
            { label: "Silk", href: "/store?q=silk" },
          ]}
        />
      </Section>

      <Section title="7 · Permission denied">
        <NoAccessState />
      </Section>

      <Section title="8 · Session expired">
        <SessionExpiredState />
      </Section>

      <Section title="10 · Success">
        <SuccessState
          label="Order placed"
          title="Thank you, Asha."
          primary={{ label: "Track order", href: "/account/orders" }}
          secondary={{ label: "Continue shopping", href: "/" }}
        >
          Order #SBM-24817 is confirmed. The seller will pack and ship it, and we&apos;ll message you
          at each step.
        </SuccessState>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-12">
      <h2 className="mb-6 text-label uppercase text-ink-muted">{title}</h2>
      {children}
    </section>
  )
}
