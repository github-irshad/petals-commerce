import { retrieveCart } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import { getBagDelivery } from "@lib/data/delivery"
import { listCartShippingMethods } from "@lib/data/fulfillment"
import { listCartPaymentMethods } from "@lib/data/payment"
import OtpSignIn from "@modules/account/components/otp-sign-in"
import Payment from "@modules/checkout/components/payment"
import PaymentWrapper from "@modules/checkout/components/payment-wrapper"
import Review from "@modules/checkout/components/review"
import Shipping from "@modules/checkout/components/shipping"
import { myCheckoutAddresses } from "@lib/data/checkout"
import { AddressStep } from "@modules/checkout/sbm/address-step"
import { CheckoutPage } from "@modules/checkout/sbm/checkout-page"
import { currentStep, shownStep } from "@modules/checkout/sbm/steps"
import { Metadata } from "next"
import { redirect } from "next/navigation"

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false },
}

/** Checkout (#173–#176). An empty or missing bag goes back to the bag page. */
export default async function Checkout(props: { params: Promise<{ countryCode: string }>; searchParams: Promise<{ step?: string }> }) {
  const [{ countryCode }, { step }] = await Promise.all([props.params, props.searchParams])
  const [cart, customer] = await Promise.all([retrieveCart(), retrieveCustomer()])
  if (!cart?.items?.length) redirect(`/${countryCode}/cart`)

  const delivery = await getBagDelivery(cart.id)
  const current = currentStep(cart, !!customer, delivery)
  const shown = shownStep(current, step)
  // Keep the URL on the step shown (the starter steps below read it until #174–#176 replace them).
  if (step !== shown && !(shown === "payment" && step === "review")) redirect(`/${countryCode}/checkout?step=${shown}`)

  const addresses = shown === "address" ? await myCheckoutAddresses() : []
  const onBag = cart.shipping_address
  const selectedId =
    addresses.find((a) => onBag && a.address_1 === onBag.address_1 && a.postal_code === onBag.postal_code && a.first_name === onBag.first_name)?.id ?? null

  const [shippingMethods, paymentMethods] =
    shown === "delivery" || shown === "payment" ? await Promise.all([listCartShippingMethods(cart.id), listCartPaymentMethods(cart.region?.id ?? "")]) : [null, null]

  return (
    <PaymentWrapper cart={cart}>
      <CheckoutPage
        cart={cart}
        customer={customer}
        delivery={delivery}
        current={current}
        shown={shown}
        bodies={{
          contact: <OtpSignIn variant="checkout" />,
          address: <AddressStep addresses={addresses} selectedId={selectedId} />,
          delivery: shippingMethods ? <Shipping cart={cart} availableShippingMethods={shippingMethods} /> : null,
          payment: paymentMethods ? (
            <div className="flex flex-col gap-8 pt-5">
              <Payment cart={cart} availablePaymentMethods={paymentMethods} />
              <Review cart={cart} />
            </div>
          ) : null,
        }}
      />
    </PaymentWrapper>
  )
}
