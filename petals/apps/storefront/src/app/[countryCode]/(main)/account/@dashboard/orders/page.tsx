import { Metadata } from "next"
import { listMyOrders, type OrderTab } from "@lib/data/my-orders"
import { OrderCards, OrdersPager, OrdersTabs } from "@modules/account/sbm/orders-list"
import { EmptyState, ErrorState, SessionExpiredState } from "@modules/ui"

export const metadata: Metadata = {
  title: "Your orders",
  description: "Track your orders package by package.",
  robots: { index: false },
}

const TABS: OrderTab[] = ["all", "in_progress", "delivered", "returns"]
const PAGE = 20
const EMPTY_TAB: Record<Exclude<OrderTab, "all">, string> = {
  in_progress: "Nothing on its way right now.",
  delivered: "No delivered orders yet.",
  returns: "No returns.",
}

/** Your orders (#181): one card per checkout, package by package; 20 a page. */
export default async function Orders(props: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  const sp = await props.searchParams
  const tab = TABS.includes(sp.tab as OrderTab) ? (sp.tab as OrderTab) : "all"
  const page = Math.max(1, Math.min(1000, Number.parseInt(sp.page ?? "1", 10) || 1))
  const data = await listMyOrders(tab, page)

  if (data === "signed_out") return <SessionExpiredState headingLevel={1} />
  if (data === "error") return <ErrorState primary={{ label: "Try again", href: `/account/orders${tab === "all" ? "" : `?tab=${tab}`}` }}>Please try again. Your orders are safe.</ErrorState>
  if (data.counts.all === 0) {
    return (
      <EmptyState label="Your orders" title="No orders yet." primary={{ label: "Start shopping", href: "/store" }}>
        Once you order, you can track it, see which seller is shipping it, and ask for a return from here.
      </EmptyState>
    )
  }

  const pages = Math.max(1, Math.ceil(data.count / PAGE))
  return (
    <div className="flex w-full flex-col gap-6" data-testid="orders-page-wrapper">
      <h1 className="m-0 font-display text-[38px] font-semibold leading-[1.05] sm:text-[48px]">Your orders</h1>
      <OrdersTabs tab={tab} counts={data.counts} />
      {data.orders.length ? (
        <>
          <OrderCards orders={data.orders} />
          <OrdersPager tab={tab} page={Math.min(page, pages)} pages={pages} />
        </>
      ) : (
        <EmptyState headingLevel={2} label="Your orders" title={tab === "all" ? "No orders on this page." : EMPTY_TAB[tab]} primary={{ label: "See all orders", href: "/account/orders" }} className="py-10 sm:py-12" />
      )}
    </div>
  )
}
