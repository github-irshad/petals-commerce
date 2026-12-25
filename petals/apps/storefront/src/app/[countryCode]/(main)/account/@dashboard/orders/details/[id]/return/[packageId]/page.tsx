import { Metadata } from "next"
import { getMyOrder } from "@lib/data/my-orders"
import { getReturnOptions } from "@lib/data/returns"
import { ReturnForm } from "@modules/account/sbm/return-form"
import { ErrorState, NotFoundState, SessionExpiredState, StatePanel } from "@modules/ui"

type Props = { params: Promise<{ id: string; packageId: string }> }

export const metadata: Metadata = { title: "Return an item", robots: { index: false } }

/** Return an item (#183): one delivered package of the shopper's own order. Not theirs: not found. */
export default async function ReturnPage(props: Props) {
  const { id, packageId } = await props.params
  const [order, options] = await Promise.all([getMyOrder(id), getReturnOptions(id, packageId)])
  if (order === "signed_out" || options === "signed_out") return <SessionExpiredState />
  if (order === "error" || options === "error") return <ErrorState primary={{ label: "Try again", href: `/account/orders/details/${id}/return/${packageId}` }}>Please try again.</ErrorState>
  if (!order || !options) return <NotFoundState primary={{ label: "All orders", href: "/account/orders" }} />
  if (!options.eligible) {
    return (
      <StatePanel label="Returns" title="This package can't be returned" primary={{ label: `Back to order #${order.number}`, href: `/account/orders/details/${id}` }}>
        {options.why_not ?? "Nothing in this package can be returned."}
      </StatePanel>
    )
  }
  return <ReturnForm orderId={id} orderNumber={order.number} packageId={packageId} options={options} />
}
