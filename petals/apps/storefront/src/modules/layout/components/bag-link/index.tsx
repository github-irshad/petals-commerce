"use client"

import { useEffect, useState } from "react"
import { getBagCount } from "@lib/data/bag-count"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon } from "@modules/ui"

/** Event the shop fires after the bag changes, so every bag icon updates. */
export const BAG_CHANGED = "sbm:bag-changed"

// The phone and the computer header each have a bag icon: they share one request. Server actions
// run one after another, so a second one would hold up "Add to bag" on a slow connection.
let asking: Promise<number> | null = null
const bagCount = () => {
  if (!asking) {
    asking = getBagCount()
    queueMicrotask(() => (asking = null)) // shared only by calls made together; a later change asks again
  }
  return asking
}

/**
 * Bag icon with the item count (44 px target). The count is read after the
 * page loads, so cached pages (product pages are static) still show the
 * visitor's own bag, and it refreshes when something is added.
 */
export default function BagLink() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let alive = true
    const load = () => bagCount().then((n) => alive && setCount(n)).catch(() => undefined)
    load()
    window.addEventListener(BAG_CHANGED, load)
    return () => {
      alive = false
      window.removeEventListener(BAG_CHANGED, load)
    }
  }, [])
  return (
    <LocalizedClientLink
      href="/cart"
      aria-label={`Bag, ${count} ${count === 1 ? "item" : "items"}`}
      className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      data-testid="nav-cart-link"
    >
      <Icon name="bag" size={22} />
      {count > 0 && (
        <span aria-hidden="true" className="absolute right-1 top-1 min-w-[18px] rounded-full bg-ink px-1 text-center text-[10px] font-semibold leading-[18px] text-surface-100">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </LocalizedClientLink>
  )
}
