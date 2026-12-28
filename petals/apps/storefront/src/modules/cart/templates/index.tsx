import { bagItems } from "@lib/util/bag-items"
import { HttpTypes } from "@medusajs/types"
import type { BagDelivery } from "@lib/data/delivery"
import { EmptyState } from "@modules/ui"
import { BagView } from "../bag/bag-view"

/** The bag page (#171, design canvas "Bag"). */
const CartTemplate = ({
  cart,
  delivery,
  returnWindowDays,
  countryCode,
}: {
  cart: HttpTypes.StoreCart | null
  delivery: BagDelivery | null
  returnWindowDays: number | null
  countryCode: string
}) => {
  const units = bagItems(cart).reduce((n, i) => n + Number(i.quantity), 0)
  return (
    <div className="mx-auto min-h-screen w-full max-w-[1440px] px-4 pb-12 pt-6 sm:px-8 sm:pb-16 sm:pt-8 lg:px-12 lg:pb-24 lg:pt-10" data-testid="cart-container">
      <div className="flex flex-col gap-2 pb-5 sm:pb-8">
        {units > 0 && <p className="m-0 text-label uppercase text-ink-muted">{units === 1 ? "1 item" : `${units} items`}</p>}
        <h1 className="m-0 font-display text-[40px] font-semibold leading-[1.05] sm:text-[56px]">Your bag</h1>
      </div>
      {cart && units > 0 ? (
        <BagView cart={cart} initialDelivery={delivery} returnWindowDays={returnWindowDays} />
      ) : (
        <div data-testid="empty-cart-message">
        <EmptyState
          label="Bag"
          title="Your bag is empty."
          headingLevel={2}
          primary={{ label: "See Mike's picks", href: `/${countryCode}/store` }}
          secondary={{ label: "Open your wishlist", href: `/${countryCode}/wishlist` }}
        >
          Start with this week&apos;s picks, or open your wishlist.
        </EmptyState>
        </div>
      )}
    </div>
  )
}

export default CartTemplate
