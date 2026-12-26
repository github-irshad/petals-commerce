import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getSellerHelp } from "@lib/seller/help"
import { getSellerOrders, ORDER_TABS, ORDERS_PAGE_SIZE, whenIn, type OrderTab, type SellerOrder } from "@lib/seller/orders"
import { PageFaqs } from "@modules/seller/components/help"
import { OrderQueue, type QueueCard } from "@modules/seller/components/order-queue"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { EmptyState, ErrorState, formatInr, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Orders · Seller Centre" }

const TAB_LABEL: Record<OrderTab, string> = { new: "New", to_pack: "To pack", ready_to_ship: "Ready to ship", shipped: "Shipped", returns: "Returns", cancelled: "Cancelled" }
const EMPTY: Record<OrderTab, [title: string, text: string]> = {
  new: ["No new orders", "New orders show here first. We'll also message you when one arrives."],
  to_pack: ["Nothing to pack", "Orders you accept move here."],
  ready_to_ship: ["Nothing waiting for pickup", "Packed orders wait here until the courier collects them."],
  shipped: ["Nothing shipped yet", "Orders on their way, and delivered ones, show here."],
  returns: ["No returns", "Orders a shopper is sending back show here."],
  cancelled: ["No cancelled orders", "Orders cancelled by you, the shopper or because they weren't accepted in time show here."],
}
const CANCELLED_BY = { shopper: "by the shopper", admin: "by our team", seller: "by you", system: "automatically" }

function pill(o: SellerOrder): QueueCard["pill"] {
  if (o.status === "placed") return o.accept_by ? { text: `Accept by ${whenIn(o.accept_by)}`, tone: "strong" } : { text: o.label, tone: "strong" }
  if (o.dispatch_by) return o.late ? { text: `Late: was due ${whenIn(o.dispatch_by)}`, tone: "late" } : { text: `Dispatch by ${whenIn(o.dispatch_by)}`, tone: "plain" }
  if (o.cancellation) return { text: `Cancelled ${CANCELLED_BY[o.cancellation.by]}`, tone: "plain" }
  return { text: o.label, tone: "plain" }
}

function open(o: SellerOrder): QueueCard["open"] {
  const href = `/seller/orders/${o.order_id}`
  if (o.status === "accepted") return { href, label: "Pack and ship", primary: true }
  if (o.status === "packed") return { href, label: "Label and shipping", primary: true }
  return o.status === "placed" || o.status === "cancelled" ? null : { href, label: "View", primary: false }
}

function card(o: SellerOrder): QueueCard {
  const place = [o.customer.first_name, [o.customer.city, o.customer.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  return {
    id: o.order_id,
    head: [`#${o.number}`, whenIn(o.placed_at)].filter(Boolean).join(" · "),
    items: o.items.map((i) => ({ id: i.id, text: `${[i.title, i.variant].filter(Boolean).join(", ")} × ${i.quantity}`, sku: i.sku })),
    thumbnail: o.items.find((i) => i.thumbnail)?.thumbnail ?? null,
    meta: [place, o.cod ? "Cash on delivery" : "Prepaid", formatInr(o.total), o.cancellation?.reason].filter(Boolean).join(" · "),
    pill: pill(o),
    canAccept: o.can_accept,
    canDecline: o.can_decline,
    open: open(o),
  }
}

/** Seller Centre orders (#113, design canvas "Orders"): accept new orders, then follow them to the shopper. */
export default async function SellerOrdersPage({ params, searchParams }: { params: Promise<{ countryCode: string }>; searchParams: Promise<{ tab?: string; page?: string }> }) {
  const { countryCode } = await params
  const sp = await searchParams
  const tab = ORDER_TABS.includes(sp.tab as OrderTab) ? (sp.tab as OrderTab) : "new"
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page ?? "1", 10) || 1))
  const [r, help] = await Promise.all([getSellerOrders(tab, page), getSellerHelp("orders")])
  const link = (t: OrderTab, p = 1) => `/seller/orders?tab=${t}${p > 1 ? `&page=${p}` : ""}`

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex flex-col gap-5">
        <h1 className="font-display text-display-l-phone sm:text-display-l">Orders</h1>
        {r.state === "expired" ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}${link(tab, page)}` }}>{r.message}</ErrorState>
        ) : (
          <>
            <nav aria-label="Order status" className="flex gap-2 overflow-x-auto border-b border-line [scrollbar-width:none]">
              {ORDER_TABS.map((t) => (
                <LocalizedClientLink
                  key={t}
                  href={link(t)}
                  aria-current={t === tab ? "page" : undefined}
                  className={`mr-2.5 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1.5 text-[14px] leading-5 text-ink ${t === tab ? "border-ink font-semibold" : "border-transparent"}`}
                >
                  {TAB_LABEL[t]} ({r.data.counts[t]})
                </LocalizedClientLink>
              ))}
            </nav>
            {/* Keyed by tab, so a message from one tab doesn't follow to the next. */}
            <OrderQueue key={tab} orders={r.data.orders.map(card)} />
            {r.data.orders.length === 0 && (
              <EmptyState label={TAB_LABEL[tab]} title={EMPTY[tab][0]} primary={{ label: "Back to dashboard", href: `/${countryCode}/seller/dashboard` }}>
                {EMPTY[tab][1]}
              </EmptyState>
            )}
            {(page > 1 || r.data.count > ORDERS_PAGE_SIZE) && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-body-s">
                {page > 1 ? (
                  <LocalizedClientLink href={link(tab, page - 1)} className="min-h-11 content-center underline underline-offset-2">
                    Previous
                  </LocalizedClientLink>
                ) : (
                  <span />
                )}
                <span className="text-ink-muted">
                  Page {page} of {Math.max(1, Math.ceil(r.data.count / ORDERS_PAGE_SIZE))}
                </span>
                {page * ORDERS_PAGE_SIZE < r.data.count ? (
                  <LocalizedClientLink href={link(tab, page + 1)} className="min-h-11 content-center underline underline-offset-2">
                    Next
                  </LocalizedClientLink>
                ) : (
                  <span />
                )}
              </nav>
            )}
            <p className="text-[12px] leading-[18px] text-ink-muted">
              Orders not accepted in time are cancelled and refunded. The accept time counts 10 am to 6 pm on your working days. Pack within your dispatch time: late dispatches lower your seller standards.
            </p>
          </>
        )}
      </div>
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}
