import Image from "next/image"
import { ReactNode } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, CapsLabel, Icon, ProductCard, ProductGrid, ProductGridItem, Signature, type ProductCardData } from "@modules/ui"

/*
 * Homepage sections (board #143, design canvas "Home"). Server-rendered.
 * Two dark bands at most: the announcement bar and "Meet Mike".
 */

function SectionHead({ label, title, action }: { label: string; title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6 sm:pb-8">
      <div className="flex flex-col gap-2">
        <CapsLabel>{label}</CapsLabel>
        <h2 className="font-display text-heading-s sm:text-heading">{title}</h2>
      </div>
      {action}
    </div>
  )
}

const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <LocalizedClientLink href={href} className="border-b border-ink pb-1 text-button uppercase text-ink">
    {children}
  </LocalizedClientLink>
)

export function Hero() {
  return (
    <section className="mx-auto flex max-w-[1440px] flex-col gap-8 px-4 pb-12 pt-8 sm:px-8 lg:flex-row lg:items-stretch lg:gap-12 lg:px-12 lg:pb-16 lg:pt-12">
      <div className="flex flex-1 flex-col justify-center gap-5 lg:py-8">
        <CapsLabel>Things worth keeping</CapsLabel>
        <h1 className="font-display text-display-xl-phone sm:text-display-xl">The best from the brands we trust. Nothing else.</h1>
        <p className="max-w-[460px] text-body-l text-ink-muted">
          Fashion, footwear, bags and beauty from independent brands and makers. Every product is picked by Mike, and every seller is verified
          before they can list, so you only see what&apos;s worth buying.
        </p>
        <div className="flex flex-wrap items-center gap-5 pt-2">
          <LocalizedClientLink href="/store" className={buttonClasses("primary")}>
            Shop new in
          </LocalizedClientLink>
        </div>
      </div>
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-photo-bg lg:aspect-auto lg:min-h-[560px] lg:flex-[1.3]">
        {/* Replaced by the homepage content editor (#94). */}
        <Image src="/home/hero-placeholder.svg" alt="" fill priority sizes="(min-width: 1024px) 55vw, 100vw" className="object-cover" />
      </div>
    </section>
  )
}

export function CategoryTiles({ categories }: { categories: { label: string; href: string }[] }) {
  if (!categories.length) return null
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 lg:px-12 lg:py-16">
      <SectionHead label="Shop by category" title="Start where you like" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
        {categories.map((c) => (
          <LocalizedClientLink key={c.href} href={c.href} className="group flex aspect-[4/5] flex-col justify-end bg-photo-bg p-4 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
            <span className="font-display text-heading-s">{c.label}</span>
            <span className="text-label uppercase text-ink-muted group-hover:text-ink">Shop</span>
          </LocalizedClientLink>
        ))}
      </div>
    </section>
  )
}

export function ProductRow({ label, title, cards, viewAll }: { label: string; title: string; cards: ProductCardData[]; viewAll?: string }) {
  if (!cards.length) return null
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 lg:px-12 lg:py-16">
      <SectionHead label={label} title={title} action={viewAll ? <TextLink href={viewAll}>View all</TextLink> : undefined} />
      <ProductGrid label={title}>
        {cards.map((p) => (
          <ProductGridItem key={p.href}>
            <ProductCard product={p} wishlistHref={p.href.replace(/\/products\/.*$/, "/wishlist")} />
          </ProductGridItem>
        ))}
      </ProductGrid>
    </section>
  )
}

export function MeetMike() {
  return (
    <section className="bg-band text-band-ink">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-8 px-4 py-12 sm:px-8 lg:flex-row lg:items-center lg:gap-16 lg:px-12 lg:py-20">
        <div className="relative aspect-[4/5] w-full max-w-[520px] overflow-hidden bg-[#2a2622] lg:flex-1">
          <span className="absolute inset-x-0 bottom-0 p-5 text-body-s text-band-muted">Photo of Mike coming soon</span>
        </div>
        <div className="flex flex-1 flex-col gap-5">
          <p className="text-label uppercase text-band-muted">Meet Mike</p>
          <h2 className="font-display text-display-l-phone sm:text-display-l">I only list what I&apos;d buy for myself, or for the people I love.</h2>
          <p className="max-w-[520px] text-body-l text-band-muted">
            Most of what&apos;s sold online is filler. I go through the brands and what they make, and turn most of them down. If I wouldn&apos;t buy it for
            myself or my family, it isn&apos;t here.
          </p>
          <Signature />
        </div>
      </div>
    </section>
  )
}

export function Brands({ brands }: { brands: { name: string; handle: string }[] }) {
  if (!brands.length) return null
  return (
    <section className="mx-auto max-w-[1440px] px-4 py-12 sm:px-8 lg:px-12 lg:py-16">
      <SectionHead label="The brands" title="Makers Mike trusts" />
      <ul className="flex flex-wrap gap-x-8 gap-y-3">
        {brands.slice(0, 18).map((b) => (
          <li key={b.handle} className="font-display text-heading-s">
            {b.name}
          </li>
        ))}
      </ul>
    </section>
  )
}

const SERVICES: { title: string; text: string; icon: "check" | "lock" | "flask" | "clock" | "bag" }[] = [
  { title: "Hand-picked", text: "Each product chosen by Mike before it goes live", icon: "check" },
  { title: "Verified sellers", text: "Every seller's GST and documents checked", icon: "lock" },
  { title: "Lab-tested beauty", text: "Lab reports for every skin and hair care product", icon: "flask" },
  { title: "Clear returns", text: "Each product shows if it can be returned", icon: "clock" },
  { title: "Secure payment", text: "UPI, cards and net banking", icon: "bag" },
]

export function Promises() {
  return (
    <section className="border-y border-line">
      <ul className="mx-auto grid max-w-[1440px] gap-6 px-4 py-10 sm:grid-cols-2 sm:px-8 lg:grid-cols-5 lg:px-12">
        {SERVICES.map((s) => (
          <li key={s.title} className="flex items-start gap-3">
            <Icon name={s.icon} size={22} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-[14px] font-semibold leading-5">{s.title}</p>
              <p className="text-body-s text-ink-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
