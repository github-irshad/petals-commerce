import { retrieveCart } from "@lib/data/cart"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon } from "@modules/ui"

/** Bag icon with the item count (44 px target). */
export default async function BagLink() {
  const cart = await retrieveCart().catch(() => null)
  const count = (cart?.items ?? []).reduce((n, i) => n + (i.quantity ?? 0), 0)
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
