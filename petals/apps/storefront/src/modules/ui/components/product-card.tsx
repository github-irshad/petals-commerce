import Image from "next/image"
import Link from "next/link"
import { ReactNode } from "react"
import { clx } from "./clx"
import { Icon } from "./icon"
import { MikesPickBadge } from "./mikes-pick-badge"
import { Price } from "./price"
import { LinkLoading } from "@modules/layout/components/page-loading"
import { WishlistHeart } from "@modules/wishlist/heart"

/**
 * Product card (board #152, design canvas "Home · Mike's picks" and
 * "Listing"): 4:5 photo on photo-bg (second photo on hover), Mike's pick
 * badge, wishlist heart, caps line (brand · category), name, why-Mike line
 * and price in the sale style. The same card is used by every grid.
 */
export type ProductCardData = {
  /** Product id; with it the heart saves to the wishlist (#165). */
  id?: string
  href: string
  title: string
  thumbnail: string | null
  hover_image?: string | null
  brand?: string | null
  category?: string | null
  why_picked?: string | null
  is_mikes_pick?: boolean
  price: number | null
  original_price?: number | null
}

export function ProductCard({
  product: p,
  wishlistHref,
  priority = false,
  sizes = "(min-width: 1024px) 25vw, (min-width: 600px) 33vw, 50vw",
}: {
  product: ProductCardData
  /** Fallback for cards without an id (e.g. the UI kit): the heart is a link. */
  wishlistHref?: string
  /** Eager-load the first row above the fold. */
  priority?: boolean
  sizes?: string
}) {
  const caps = [p.brand, p.category].filter(Boolean).join(" · ")
  return (
    <article className="group relative flex flex-col gap-3">
      <Link href={p.href} className="flex flex-col gap-3 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
        <span className="relative block aspect-[4/5] overflow-hidden bg-photo-bg">
          {p.thumbnail ? (
            <Image src={p.thumbnail} alt={p.title} fill sizes={sizes} priority={priority} className="object-cover transition-opacity duration-300 motion-reduce:transition-none" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-body-s text-ink-muted">Photo coming soon</span>
          )}
          {p.hover_image && (
            <Image
              src={p.hover_image}
              alt=""
              fill
              sizes={sizes}
              className="object-cover opacity-0 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none"
            />
          )}
          {p.is_mikes_pick && <MikesPickBadge className="absolute left-2.5 top-2.5" />}
        </span>
        <span className="flex flex-col gap-1">
          {caps && <span className="text-label uppercase text-ink-muted">{caps}</span>}
          <span className="text-[14px] font-medium leading-5">{p.title}</span>
          {p.why_picked && <span className="line-clamp-2 text-body-s text-ink-muted">{p.why_picked}</span>}
          {p.price !== null ? (
            <Price amount={p.price} originalAmount={p.original_price ?? undefined} />
          ) : (
            <span className="text-body-s text-ink-muted">Price coming soon</span>
          )}
        </span>
        <LinkLoading />
      </Link>
      {p.id ? (
        <span className="absolute right-1 top-1">
          <WishlistHeart productId={p.id} title={p.title} />
        </span>
      ) : wishlistHref && (
        <Link
          href={wishlistHref}
          aria-label={`Save ${p.title} to your wishlist`}
          className="absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface-100/90">
            <Icon name="heart" size={18} />
          </span>
        </Link>
      )}
    </article>
  )
}

/** Product grid: 2 / 3 / 4 columns (360–599 / 600–1023 / 1024+), the same gaps as the skeleton. */
export function ProductGrid({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div role="list" aria-label={label} className={clx("grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4", className)}>
      {children}
    </div>
  )
}

export function ProductGridItem({ children }: { children: ReactNode }) {
  return <div role="listitem">{children}</div>
}
