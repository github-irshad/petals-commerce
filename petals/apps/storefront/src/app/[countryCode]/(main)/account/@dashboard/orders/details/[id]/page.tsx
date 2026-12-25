import { Metadata } from "next"
import { getMyOrder } from "@lib/data/my-orders"
import { listTicketsForOrder } from "@lib/data/tickets"
import { OrderDetailView } from "@modules/account/sbm/order-detail"
import { ErrorState, NotFoundState, SessionExpiredState } from "@modules/ui"

type Props = { params: Promise<{ id: string }> }

export const metadata: Metadata = { title: "Order details", robots: { index: false } }

/** Order detail (#182): one checkout, package by package. Someone else's order shows as not found. */
export default async function OrderDetailPage(props: Props) {
  const { id } = await props.params
  const [order, tickets] = await Promise.all([getMyOrder(id), listTicketsForOrder(id)])
  if (order === "signed_out") return <SessionExpiredState />
  if (order === "error") return <ErrorState primary={{ label: "Try again", href: `/account/orders/details/${id}` }}>Please try again. Your order is safe.</ErrorState>
  if (!order) return <NotFoundState primary={{ label: "All orders", href: "/account/orders" }} />
  return <OrderDetailView order={order} tickets={tickets} />
}
