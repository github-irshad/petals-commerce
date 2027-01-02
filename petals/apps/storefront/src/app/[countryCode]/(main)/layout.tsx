import { Metadata } from "next"

import { retrieveCart } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import { getBaseURL } from "@lib/util/env"
import CartMismatchBanner from "@modules/layout/components/cart-mismatch-banner"
import Footer from "@modules/layout/templates/footer"
import Nav from "@modules/layout/templates/nav"
import PageLoading from "@modules/layout/components/page-loading"
import MiniBag from "@modules/layout/components/mini-bag"
import { getWishlistIds } from "@lib/data/wishlist"
import { WishlistProvider } from "@modules/wishlist/provider"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
}

export default async function PageLayout(props: { children: React.ReactNode }) {
  // getWishlistIds is empty for signed-out visitors.
  const [customer, wishlistIds, cart] = await Promise.all([retrieveCustomer(), getWishlistIds(), retrieveCart()])

  return (
    <>
      <PageLoading />
      <Nav />
      {customer && cart && (
        <CartMismatchBanner customer={customer} cart={cart} />
      )}

      <WishlistProvider initialIds={wishlistIds}>{props.children}</WishlistProvider>
      <Footer />
      <MiniBag />
    </>
  )
}
