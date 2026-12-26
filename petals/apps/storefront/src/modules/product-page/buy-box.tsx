"use client"

import { useParams, useRouter } from "next/navigation"
import { useMemo, useState, useTransition } from "react"
import { addToBag } from "@lib/data/cart"
import { awayText, noDateBack } from "@lib/util/arrival"
import { BAG_CHANGED } from "@modules/layout/components/bag-link"
import { BAG_ADDED } from "@modules/layout/components/mini-bag"
import { Icon, Price } from "@modules/ui"
import { WishlistHeart } from "@modules/wishlist/heart"
import { useWishlist } from "@modules/wishlist/provider"

/*
 * Price, options and Add to bag (board #148). Every option (size, colour…)
 * must be chosen before adding; the bag updates optimistically and rolls
 * back with a message if the server refuses. On phones the price and the
 * button also sit in a sticky bar at the bottom.
 */
export type BuyVariant = {
  id: string
  options: Record<string, string>
  price: number | null
  original_price: number | null
  in_stock: boolean
  low_stock: number | null
}
export type BuyOption = { title: string; values: string[] }

export default function BuyBox({
  productId,
  options,
  variants,
  title,
  hasSizeGuide = false,
  unitPrice = null,
  awayUntil = null,
}: {
  productId: string
  options: BuyOption[]
  variants: BuyVariant[]
  title: string
  hasSizeGuide?: boolean
  unitPrice?: string | null
  /** The seller's first day back while they are on vacation (#116): nothing can be added until then. */
  awayUntil?: string | null
}) {
  const router = useRouter()
  const { countryCode } = useParams<{ countryCode: string }>()
  // A single-value option (e.g. "Free size") is chosen for the shopper.
  const [picked, setPicked] = useState<Record<string, string>>(() =>
    Object.fromEntries(options.filter((o) => o.values.length === 1).map((o) => [o.title, o.values[0]]))
  )
  const [missing, setMissing] = useState(false)
  const [state, setState] = useState<"idle" | "added" | "error">("idle")
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const wishlist = useWishlist()

  const chosen = useMemo(
    () => (options.every((o) => picked[o.title]) ? variants.find((v) => options.every((o) => v.options[o.title] === picked[o.title])) : undefined),
    [picked, options, variants]
  )
  const prices = variants.map((v) => v.price).filter((p): p is number => p !== null)
  const from = prices.length ? Math.min(...prices) : null
  const shown = chosen ?? (prices.length && new Set(prices).size === 1 ? variants[0] : undefined)

  // A value is unavailable when no in-stock variant has it together with the other picks.
  const available = (title: string, value: string) =>
    variants.some((v) => v.in_stock && v.options[title] === value && options.every((o) => o.title === title || !picked[o.title] || v.options[o.title] === picked[o.title]))

  const add = () => {
    if (!chosen) {
      setMissing(true)
      return
    }
    if (!chosen.in_stock) return
    setMissing(false)
    setMessage(null)
    setState("added") // optimistic
    start(async () => {
      try {
        const r = await addToBag({ variantId: chosen.id, quantity: 1, countryCode })
        if (!r.ok) {
          setState("error")
          setMessage(r.message ?? "We couldn't add this to your bag. Please try again.")
          return
        }
        window.dispatchEvent(new Event(BAG_CHANGED)) // header bag count
        window.dispatchEvent(new Event(BAG_ADDED)) // mini-cart drawer (#172)
        // "Move to bag" from the wishlist (#165): once it's in the bag, take it off the wishlist.
        if (new URLSearchParams(window.location.search).get("from") === "wishlist" && wishlist.saved.has(productId)) {
          await wishlist.toggle(productId)
        }
        router.refresh()
      } catch {
        setState("error")
        setMessage("We couldn't add this to your bag. Please try again.")
      }
    })
  }
  const label = awayUntil ? (noDateBack(awayUntil) ? "Not available" : "Seller away") : !chosen ? "Add to bag" : !chosen.in_stock ? "Out of stock" : state === "added" ? "Added to bag" : "Add to bag"
  const firstMissing = options.find((o) => !picked[o.title])?.title.toLowerCase() ?? "size"

  const price = shown?.price ?? null
  const priceLine =
    price !== null ? (
      <Price amount={price} originalAmount={shown?.original_price ?? undefined} className="text-[20px] leading-7" />
    ) : from !== null ? (
      <p className="text-[20px] leading-7 tabular-nums">From ₹{from.toLocaleString("en-IN")}</p>
    ) : (
      <p className="text-body text-ink-muted">Price coming soon</p>
    )

  return (
    <div className="flex flex-col gap-6">
      <div>
        {priceLine}
        <p className="text-[12px] leading-[18px] text-ink-muted">{unitPrice ? `${unitPrice} · ` : ""}Inclusive of all taxes</p>
      </div>

      {options
        .filter((o) => o.values.length > 1)
        .map((o) => (
          <fieldset key={o.title} className="flex flex-col gap-3">
            <legend className="flex w-full items-center justify-between pb-3 text-label uppercase">
              <span>
                {o.title}
                {picked[o.title] ? <span className="font-normal normal-case tracking-normal text-ink-muted">: {picked[o.title]}</span> : null}
              </span>
              {hasSizeGuide && /size/i.test(o.title) && (
                <a
                  href="#size-and-fit"
                  onClick={() => {
                    const el = document.getElementById("size-and-fit") as HTMLDetailsElement | null
                    if (el) el.open = true
                  }}
                  className="font-normal normal-case tracking-normal text-ink underline underline-offset-2"
                >
                  Size guide
                </a>
              )}
            </legend>
            <div className="flex flex-wrap gap-2">
              {o.values.map((v) => {
                const on = picked[o.title] === v
                const ok = available(o.title, v)
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={on}
                    aria-label={ok ? `${o.title} ${v}` : `${o.title} ${v}, out of stock`}
                    onClick={() => {
                      setPicked({ ...picked, [o.title]: v })
                      setMissing(false)
                      setState("idle")
                    }}
                    className={`min-h-11 min-w-11 border px-3 text-body-s ${on ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-surface-0 text-ink"} ${ok ? "" : "text-ink-muted line-through"}`}
                  >
                    {v}
                  </button>
                )
              })}
            </div>
          </fieldset>
        ))}

      {missing && (
        <p role="alert" className="flex items-center gap-1.5 text-body-s text-error">
          <Icon name="alert" size={16} /> Pick a {firstMissing} first.
        </p>
      )}
      {awayUntil && (
        <p role="status" className="flex items-start gap-1.5 text-body-s">
          <Icon name="clock" size={16} className="mt-0.5 shrink-0" /> {awayText(awayUntil)}
        </p>
      )}
      {chosen?.in_stock && chosen.low_stock !== null && <p className="text-body-s text-ink">Only {chosen.low_stock} left</p>}

      <div className="hidden gap-3 lg:flex">
        <button
          type="button"
          onClick={add}
          disabled={pending || !!awayUntil || (chosen ? !chosen.in_stock : false)}
          className="min-h-12 flex-1 bg-ink px-8 text-button uppercase text-surface-100 disabled:bg-surface-200 disabled:text-ink-muted"
        >
          {label}
        </button>
        <WishlistHeart productId={productId} title={title} variant="inline" />
      </div>
      {state === "added" && !pending && (
        <p role="status" className="text-body-s text-success">
          Added to your bag.{" "}
          <a href={`/${countryCode}/cart`} className="text-ink underline underline-offset-2">
            View bag
          </a>
        </p>
      )}
      {message && (
        <p role="alert" className="text-body-s text-error">
          {message}
        </p>
      )}

      {/* Room under the footer for the sticky bar below 1024 px */}
      <style>{"@media (max-width: 1023px) { body { padding-bottom: 76px } }"}</style>
      {/* Phones and tablets: sticky bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-surface-100 px-4 py-3 lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12px] leading-4 text-ink-muted">{title}</p>
          {priceLine}
        </div>
        <WishlistHeart productId={productId} title={title} variant="inline" />
        <button
          type="button"
          onClick={add}
          disabled={pending || !!awayUntil || (chosen ? !chosen.in_stock : false)}
          className="min-h-12 shrink-0 bg-ink px-6 text-button uppercase text-surface-100 disabled:bg-surface-200 disabled:text-ink-muted"
        >
          {label}
        </button>
      </div>
    </div>
  )
}
