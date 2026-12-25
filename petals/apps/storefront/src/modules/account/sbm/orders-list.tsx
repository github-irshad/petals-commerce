import Image from "next/image"
import type { OrderCard, OrderTab } from "@lib/data/my-orders"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { arrivalText } from "@lib/util/arrival"
import { formatInr } from "@modules/ui"
import { BADGE, dateIn, dayIn } from "./order-status"

/*
 * "Your orders" (#181, design canvas "Account" orders): one card per
 * checkout with its number, date, item count and total, then each seller
 * package with its status. Tabs and pages are plain links, so the list
 * works without JavaScript and every view has its own URL.
 */

const TABS: [OrderTab, string][] = [
  ["all", "All"],
  ["in_progress", "In progress"],
  ["delivered", "Delivered"],
  ["returns", "Returns"],
]

const list = (names: string[]) => (names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

function meta(p: OrderCard["packages"][number]) {
  const seller = p.seller_name ? `Sold by ${p.seller_name}` : "Sold by a verified seller"
  switch (p.status) {
    case "delivered":
      return `Delivered ${dateIn(p.delivered_at, false)}${p.return_until ? ` · Return until ${dayIn(p.return_until)}` : ""}`
    case "cancelled":
      return `${seller} · Cancelled`
    case "return_requested":
    case "returned":
      return seller
    default:
      return p.arrives_to ? `${seller} · ${arrivalText(p.arrives_to, p.arrives_to)}` : seller
  }
}

const action = (p: OrderCard["packages"][number]) => (p.status === "shipped" || p.status === "out_for_delivery" || p.status === "delivery_failed" ? "Track" : p.status === "delivered" && (p.return_option ? p.return_option.can_return : !!p.return_until) ? "Return" : "Details")

export function OrdersTabs({ tab, counts }: { tab: OrderTab; counts: Record<OrderTab, number> }) {
  return (
    <nav aria-label="Filter orders" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
      {TABS.map(([key, label]) => {
        const on = key === tab
        return (
          <LocalizedClientLink
            key={key}
            href={key === "all" ? "/account/orders" : `/account/orders?tab=${key}`}
            aria-current={on ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-circle border px-4 text-[13px] font-medium leading-5 ${on ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-surface-0 text-ink"}`}
            data-testid={`orders-tab-${key}`}
          >
            {label}
            {key !== "all" && counts[key] > 0 ? <span className="ml-1.5 tabular-nums opacity-80">{counts[key]}</span> : null}
          </LocalizedClientLink>
        )
      })}
    </nav>
  )
}

export function OrderCards({ orders }: { orders: OrderCard[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-4 p-0" data-testid="orders-list">
      {orders.map((o) => {
        const href = `/account/orders/details/${o.id}`
        return (
          <li key={o.id}>
            <article className="border border-line bg-surface-0" aria-labelledby={`order-${o.id}`} data-testid="order-card">
              <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 bg-surface-200 px-5 py-3.5 text-[13px] leading-5">
                <span id={`order-${o.id}`}>
                  <span className="text-ink-muted">Order </span>
                  <strong className="font-semibold">#{o.number}</strong>
                </span>
                <span className="text-ink-muted">
                  {dateIn(o.placed_at)} · {o.item_count} {o.item_count === 1 ? "item" : "items"}
                </span>
                {/* The order's status from its packages (#44) */}
                {(o.status === "cancelled" || o.status === "partially_cancelled") && o.status_label && <span className="text-ink-muted">{o.status_label}</span>}
                <span className="font-medium tabular-nums">{formatInr(o.total)}</span>
                <LocalizedClientLink href={href} className="font-medium text-ink underline underline-offset-2">
                  Order details<span className="sr-only"> for #{o.number}</span>
                </LocalizedClientLink>
              </div>
              {o.packages.map((p) => {
                const thumb = p.items.find((i) => i.thumbnail)?.thumbnail
                return (
                  <div key={p.order_id} className="flex items-start gap-4 border-t border-line px-5 py-4 sm:items-center" data-testid="order-package">
                    <span className="relative aspect-[4/5] w-16 shrink-0 overflow-hidden bg-photo-bg">
                      {thumb && <Image src={thumb} alt="" fill sizes="64px" className="object-cover" />}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className={`self-start rounded-soft px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] ${BADGE[p.status]}`} data-testid="package-status">
                        {p.label}
                      </span>
                      <span className="text-[14px] font-medium leading-5">{list(p.items.map((i) => (i.quantity > 1 ? `${i.title} × ${i.quantity}` : i.title)))}</span>
                      <span className="text-[13px] leading-5 text-ink-muted">{meta(p)}</span>
                      <LocalizedClientLink
                        href={href}
                        className="mt-1.5 inline-flex min-h-11 items-center self-start border border-ink px-4 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink sm:hidden"
                      >
                        {action(p)}
                      </LocalizedClientLink>
                    </div>
                    <LocalizedClientLink
                      href={href}
                      className="hidden min-h-11 shrink-0 items-center border border-ink px-4 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink sm:inline-flex"
                    >
                      {action(p)}
                    </LocalizedClientLink>
                  </div>
                )
              })}
            </article>
          </li>
        )
      })}
    </ul>
  )
}

export function OrdersPager({ tab, page, pages }: { tab: OrderTab; page: number; pages: number }) {
  if (pages <= 1) return null
  const at = (n: number) => `/account/orders?${tab === "all" ? "" : `tab=${tab}&`}page=${n}`
  const btn = "inline-flex min-h-11 items-center border border-ink px-5 text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink"
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 pt-2">
      {page > 1 ? <LocalizedClientLink href={at(page - 1)} className={btn}>Newer</LocalizedClientLink> : <span />}
      <span className="text-[13px] leading-5 text-ink-muted">
        Page {page} of {pages}
      </span>
      {page < pages ? <LocalizedClientLink href={at(page + 1)} className={btn}>Older</LocalizedClientLink> : <span />}
    </nav>
  )
}
