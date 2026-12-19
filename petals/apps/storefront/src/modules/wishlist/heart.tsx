"use client"

import { useState } from "react"
import { Icon } from "@modules/ui/components/icon"
import { clx } from "@modules/ui/components/clx"
import { useWishlist } from "./provider"

/** Wishlist heart (board #165): fills when saved; optimistic; a signed-out tap goes to sign-in and saves after. */
export function WishlistHeart({ productId, title, variant = "card" }: { productId: string; title: string; variant?: "card" | "inline" }) {
  const { saved, toggle } = useWishlist()
  const [error, setError] = useState<string>()
  const on = saved.has(productId)
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? `Remove ${title} from your wishlist` : `Save ${title} to your wishlist`}
        onClick={async (e) => {
          e.preventDefault()
          e.stopPropagation()
          setError(undefined)
          const r = await toggle(productId)
          if (!r.ok && r.message) setError(r.message)
        }}
        className={clx(
          "inline-flex items-center justify-center text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink",
          variant === "card" ? "h-11 w-11 rounded-full" : "min-h-12 min-w-12 border border-line-strong bg-surface-0"
        )}
        data-testid="wishlist-heart"
      >
        <span className={clx("inline-flex items-center justify-center", variant === "card" && "h-8 w-8 rounded-full bg-surface-100/90")}>
          <Icon name="heart" size={18} className={on ? "fill-current" : undefined} />
        </span>
      </button>
      {error && (
        <span role="alert" className="sr-only">
          {error}
        </span>
      )}
    </>
  )
}
