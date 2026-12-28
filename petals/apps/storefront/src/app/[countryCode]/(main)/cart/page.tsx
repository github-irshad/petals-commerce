import { retrieveCart } from "@lib/data/cart"
import { bagItems } from "@lib/util/bag-items"
import { getBrandConfig } from "@lib/data/brand-config"
import { getBagDelivery } from "@lib/data/delivery"
import CartTemplate from "@modules/cart/templates"
import { Metadata } from "next"

export const metadata: Metadata = {
  title: "Your bag",
  description: "Your bag, grouped by seller package.",
  robots: { index: false },
}

export default async function Cart(props: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await props.params
  const [cart, brand] = await Promise.all([retrieveCart(), getBrandConfig()])
  const delivery = cart && bagItems(cart).length ? await getBagDelivery(cart.id) : null

  return <CartTemplate cart={cart} delivery={delivery} returnWindowDays={brand?.return_window_days ?? null} countryCode={countryCode} />
}
