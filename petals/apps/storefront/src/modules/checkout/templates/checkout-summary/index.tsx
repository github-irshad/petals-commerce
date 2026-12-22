import { Heading } from "@modules/common/components/ui"

import ItemsPreviewTemplate from "@modules/cart/templates/preview"
import DiscountCode from "@modules/checkout/components/discount-code"
import CartTotals from "@modules/common/components/cart-totals"
import Divider from "@modules/common/components/divider"
import { HttpTypes } from "@medusajs/types"
import { getBagDelivery } from "@lib/data/delivery"
import { PackagesNote } from "@modules/cart/components/packages/delivery-lines"

const CheckoutSummary = async ({ cart }: { cart: HttpTypes.StoreCart }) => {
  // Delivery per seller package (#88); the bag's own address prices it.
  const delivery = await getBagDelivery(cart.id)
  return (
    <div className="sticky top-0 flex flex-col-reverse small:flex-col gap-y-8 py-8 small:py-0 ">
      <div className="w-full bg-white flex flex-col">
        <Divider className="my-6 small:hidden" />
        <Heading
          level="h2"
          className="flex flex-row text-3xl-regular items-baseline"
        >
          In your Cart
        </Heading>
        <Divider className="my-6" />
        {(delivery?.packages.length ?? 0) > 1 && (
          <div className="mb-6">
            <PackagesNote count={delivery!.packages.length} />
          </div>
        )}
        <CartTotals totals={cart} delivery={delivery} />
        <ItemsPreviewTemplate cart={cart} />
        <div className="my-6">
          <DiscountCode cart={cart} />
        </div>
      </div>
    </div>
  )
}

export default CheckoutSummary
