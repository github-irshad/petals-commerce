import { retrieveCart } from "@lib/data/cart"
import { retrieveCustomer } from "@lib/data/customer"
import { getBagDelivery } from "@lib/data/delivery"
import { listCartPaymentMethods } from "@lib/data/payment"
import OtpSignIn from "@modules/account/components/otp-sign-in"
import Payment from "@modules/checkout/components/payment"
import PaymentWrapper from "@modules/checkout/components/payment-wrapper"
import Review from "@modules/checkout/components/review"
import { bagBillingGstin, myCheckoutAddresses } from "@lib/data/checkout"
import { AddressStep } from "@modules/checkout/sbm/address-step"
import { BillingSection, type BillingNow } from "@modules/checkout/sbm/billing-section"
import { DeliveryStep } from "@modules/checkout/sbm/delivery-step"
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

  const paymentMethods = shown === "payment" ? await listCartPaymentMethods(cart.region?.id ?? "") : null
  const itemNames = Object.fromEntries((cart.items ?? []).map((i) => [i.id, `${i.product_title ?? i.title}${Number(i.quantity) > 1 ? ` × ${i.quantity}` : ""}`]))

  // Billing for the invoice (#175): the delivery address unless it differs or has a GSTIN.
  const bill = cart.billing_address
  const ship = cart.shipping_address
  const gstin = shown === "payment" ? await bagBillingGstin(cart.id) : null
  const sameAsDelivery = !bill?.address_1 || (bill.address_1 === ship?.address_1 && bill.postal_code === ship?.postal_code && !bill.company && !gstin)
  const billing: BillingNow = {
    same: sameAsDelivery,
    name: sameAsDelivery ? "" : bill?.company || [bill?.first_name, bill?.last_name].filter(Boolean).join(" "),
    gstin: sameAsDelivery ? "" : gstin ?? "",
    address_1: sameAsDelivery ? "" : bill?.address_1 ?? "",
    city: sameAsDelivery ? "" : bill?.city ?? "",
    postal_code: sameAsDelivery ? "" : bill?.postal_code ?? "",
    province: sameAsDelivery ? "" : bill?.province ?? "",
  }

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
          delivery: delivery?.deliverable ? <DeliveryStep delivery={delivery} itemNames={itemNames} /> : null,
          payment: paymentMethods ? (
            <div className="flex flex-col gap-8 pt-5">
              <BillingSection initial={billing} />
              <Payment cart={cart} availablePaymentMethods={paymentMethods} />
              <Review cart={cart} />
            </div>
          ) : null,
        }}
      />
    </PaymentWrapper>
  )
}
