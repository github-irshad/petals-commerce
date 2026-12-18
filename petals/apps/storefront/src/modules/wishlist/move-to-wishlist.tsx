"use client"

import { useState, useTransition } from "react"
import { usePathname, useParams, useRouter } from "next/navigation"
import { deleteLineItem } from "@lib/data/cart"
import { toggleWishlist } from "@lib/data/wishlist"
import { BAG_CHANGED } from "@modules/layout/components/bag-link"

/** "Move to wishlist" on a bag line (board #165): save the product, then take the line out of the bag. */
export function MoveToWishlist({ lineId, productId, title }: { lineId: string; productId: string; title: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string>()
  const router = useRouter()
  const path = usePathname()
  const { countryCode } = useParams<{ countryCode: string }>()
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={pending}
        aria-label={`Move ${title} to your wishlist`}
        onClick={() =>
          start(async () => {
            setError(undefined)
            const r = await toggleWishlist(productId, true, path)
            if (!r.ok) {
              if (r.signIn) return router.push(`/${countryCode}/account`)
              return setError(r.message)
            }
            await deleteLineItem(lineId).catch(() => setError("Saved to your wishlist, but we couldn't take it out of your bag."))
            window.dispatchEvent(new Event(BAG_CHANGED))
            router.refresh()
          })
        }
        className="min-h-10 text-left text-[13px] font-medium leading-5 underline disabled:text-ink-muted"
        data-testid="move-to-wishlist"
      >
        {pending ? "Moving…" : "Move to wishlist"}
      </button>
      {error && <span role="alert" className="text-[12px] leading-4 text-error">{error}</span>}
    </span>
  )
}
