"use client"

import Image from "next/image"
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { HttpTypes } from "@medusajs/types"
import { changeBagLine, removeBagLine } from "@lib/data/cart"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { BAG_CHANGED } from "@modules/layout/components/bag-link"
import { MoveToWishlist } from "@modules/wishlist/move-to-wishlist"
import { CapsLabel, formatInr, useOnline } from "@modules/ui"

/** Most of one item a bag can hold (backend MAX_LINE_QUANTITY, #79). */
export const MAX_QUANTITY = 10

const RETURN_ICON = "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4"
const NO_RETURN_ICON = "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM6 6l12 12"

/** "Tan · UK 8": the variant's option values, else its title. */
function variantText(item: HttpTypes.StoreCartLineItem) {
  const values = (item.variant?.options ?? []).map((o) => o?.value).filter(Boolean)
  return values.length ? values.join(" · ") : item.variant_title ?? ""
}

/** One bag line (#171, design canvas "Bag"): photo, brand, name, variant, price, returns, −/+, wishlist, remove. */
export function BagLine({
  item,
  brand,
  returnable,
  returnWindowDays,
}: {
  item: HttpTypes.StoreCartLineItem
  brand: string | null
  returnable: boolean
  returnWindowDays: number | null
}) {
  const router = useRouter()
  const online = useOnline()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string>()
  const title = item.product_title ?? item.title ?? "This item"
  const href = item.product_handle ? `/products/${item.product_handle}` : "/store"
  const quantity = Number(item.quantity)
  const amount = Number(item.unit_price ?? 0) * quantity
  const canReturn = returnable && (returnWindowDays ?? 0) > 0
  // Unknown return window (brand settings not loaded): say nothing rather than guess.
  const showReturns = !returnable || canReturn

  const run = (action: () => Promise<{ ok: true } | { ok: false; message: string }>) => {
    if (!online) return setError("You're offline. Check your connection and try again.")
    setError(undefined)
    start(async () => {
      const r = await action()
      if (!r.ok) return setError(r.message)
      window.dispatchEvent(new Event(BAG_CHANGED))
      router.refresh()
    })
  }

  return (
    <article className="flex gap-3.5 border-b border-line py-5 sm:gap-5" data-testid="product-row" aria-busy={pending}>
      <LocalizedClientLink href={href} aria-label={title} className="relative block aspect-[4/5] w-[88px] shrink-0 overflow-hidden bg-photo-bg sm:w-28">
        {item.thumbnail && <Image src={item.thumbnail} alt="" fill sizes="112px" className="object-cover" />}
      </LocalizedClientLink>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            {brand && <CapsLabel className="m-0">{brand}</CapsLabel>}
            <LocalizedClientLink href={href} className="text-[15px] font-medium leading-[22px] text-ink" data-testid="product-title">
              {title}
            </LocalizedClientLink>
            {variantText(item) && <p className="m-0 text-body-s text-ink-muted" data-testid="product-variant">{variantText(item)}</p>}
          </div>
          <p className="m-0 whitespace-nowrap text-[15px] font-medium leading-[22px] tabular-nums" data-testid="product-price">
            {formatInr(amount)}
          </p>
        </div>
        {showReturns && (
        <p className="m-0 flex items-center gap-1.5 text-[12px] leading-[18px] text-ink-muted">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d={canReturn ? RETURN_ICON : NO_RETURN_ICON} />
          </svg>
          {canReturn ? `Returnable within ${returnWindowDays} days if unused` : "Not returnable once delivered"}
        </p>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1.5">
          <div role="group" aria-label={`Quantity for ${title}`} className="inline-flex items-center border border-line-strong">
            <button
              type="button"
              aria-label="Decrease quantity"
              disabled={pending || quantity <= 1}
              onClick={() => run(() => changeBagLine(item.id, quantity - 1))}
              className="h-10 w-11 text-[18px] text-ink disabled:text-ink-muted"
              data-testid="quantity-decrease"
            >
              −
            </button>
            <span aria-live="polite" className="min-w-7 text-center text-[14px] font-medium tabular-nums" data-testid="product-quantity">
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              disabled={pending || quantity >= MAX_QUANTITY}
              onClick={() => run(() => changeBagLine(item.id, quantity + 1))}
              className="h-10 w-11 text-[18px] text-ink disabled:text-ink-muted"
              data-testid="quantity-increase"
            >
              +
            </button>
          </div>
          {item.product_id && <MoveToWishlist lineId={item.id} productId={item.product_id} title={title} />}
          <button
            type="button"
            disabled={pending}
            aria-label={`Remove ${title} from your bag`}
            onClick={() => run(() => removeBagLine(item.id))}
            className="min-h-10 text-[13px] font-medium leading-5 underline disabled:text-ink-muted"
            data-testid="product-delete-button"
          >
            Remove
          </button>
        </div>
        {error && (
          <p role="alert" className="m-0 text-[12px] leading-4 text-error">
            {error}
          </p>
        )}
      </div>
    </article>
  )
}
