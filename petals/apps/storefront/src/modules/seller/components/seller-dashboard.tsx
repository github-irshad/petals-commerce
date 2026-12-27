import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { buttonClasses, CapsLabel, formatInr } from "@modules/ui"
import type { Dashboard, DashboardTodo } from "@lib/seller/dashboard"
import { payoutDay } from "@lib/seller/payouts"
import { MetricBar, rateText, targetText } from "./metric-bar"

/** Greeting by the time in India. */
function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now))
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
}

const TODO_HREF: Partial<Record<DashboardTodo["kind"], string>> = {
  agreement: "/seller/onboarding/agreement",
  new_orders: "/seller/orders",
  returns: "/seller/returns",
  to_ship: "/seller/orders?tab=to_pack",
  health: "/seller/performance",
}
const todoHref = (t: DashboardTodo) => TODO_HREF[t.kind] ?? "/seller/products"

/**
 * Seller Centre home (board #107, design canvas "Seller Centre · Dashboard"):
 * today's numbers, what needs attention, the seller's standards and next payout.
 */
export function SellerDashboard({ d }: { d: Dashboard }) {
  const p = d.products
  const kpis = [
    { label: "Live products", value: p.live, note: p.live ? "Shoppers can buy these" : "None live yet", strong: false },
    { label: "Waiting for Mike", value: p.pending, note: p.pending ? "Mike is reviewing these" : "Nothing waiting", strong: false },
    { label: "Sent back to you", value: p.sent_back, note: p.sent_back ? "Fix and send again" : "Nothing sent back", strong: p.sent_back > 0 },
    { label: "Drafts", value: p.draft, note: p.draft ? "Not sent for review yet" : "No drafts", strong: false },
  ]
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-body-s text-ink-muted">
            {greeting()}, {d.seller.name}
          </p>
          <h1 className="font-display text-display-l-phone sm:text-display-l">Today</h1>
        </div>
        <LocalizedClientLink href="/seller/products/new" className={buttonClasses("primary")}>
          + Add product
        </LocalizedClientLink>
      </div>

      {d.seller.status !== "approved" && (
        <p role="status" className="border border-ink bg-surface-0 px-4 py-3 text-body-s">
          {d.seller.status === "paused" ? "Your shop is paused: shoppers can't order from you right now." : "You can't add new products right now. Your live products stay on sale."}{" "}
          <LocalizedClientLink href="/seller/performance" className="text-ink underline underline-offset-4">
            See why
          </LocalizedClientLink>
        </p>
      )}

      <section aria-label="Your products" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <LocalizedClientLink
            key={k.label}
            href="/seller/products"
            className={`flex flex-col gap-1.5 border bg-surface-0 p-[18px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${k.strong ? "border-ink" : "border-line"}`}
          >
            <span className="text-[12px] leading-[18px] text-ink-muted">{k.label}</span>
            <span className="text-[32px] font-medium leading-9 tabular-nums">{k.value}</span>
            <span className={`text-[12px] leading-[18px] ${k.strong ? "text-ink" : "text-ink-muted"}`}>{k.note}</span>
          </LocalizedClientLink>
        ))}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="todo-h" className="flex flex-col gap-2.5">
          <h2 id="todo-h" className="text-label uppercase">
            Needs your attention
          </h2>
          {d.todos.length ? (
            <ul className="border border-line bg-surface-0">
              {d.todos.map((t, i) => (
                <li key={`${t.kind}-${t.product_id ?? i}`} className="border-b border-line last:border-b-0">
                  <LocalizedClientLink href={todoHref(t)} className="flex items-center gap-3.5 px-4 py-3.5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                    <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${t.urgent ? "bg-error" : "bg-ink"}`} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[14px] font-medium leading-5">{t.title}</span>
                      <span className="text-[12px] leading-[18px] text-ink-muted">{t.text}</span>
                    </span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" className="shrink-0">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </LocalizedClientLink>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border border-line bg-surface-0 px-4 py-5 text-body-s text-ink-muted">
              {p.total ? "All caught up. Nothing needs you right now." : "Add your first product to get started. Mike reviews every listing before it goes live."}
            </p>
          )}
        </section>

        <section aria-labelledby="orders-h" className="flex flex-col gap-2.5">
          <h2 id="orders-h" className="text-label uppercase">
            Orders
          </h2>
          <dl className="grid grid-cols-3 border border-line bg-surface-0">
            {([["New", d.orders.new, "new"], ["To pack", d.orders.to_pack, "to_pack"], ["Ready to ship", d.orders.ready_to_ship, "ready_to_ship"]] as const).map(([label, n, tab]) => (
              <div key={tab} className="flex flex-col gap-1 border-r border-line p-4 last:border-r-0">
                <dt className="text-[12px] leading-[18px] text-ink-muted">{label}</dt>
                <dd className="text-[24px] font-medium leading-8 tabular-nums">
                  <LocalizedClientLink href={`/seller/orders?tab=${tab}`} aria-label={`${label}: ${n}`} className="text-ink underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                    {n}
                  </LocalizedClientLink>
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-3.5 flex items-baseline justify-between gap-3">
            <h2 className="text-label uppercase">Your standards</h2>
            <LocalizedClientLink href="/seller/performance" className="text-body-s text-ink underline underline-offset-4">
              See performance
            </LocalizedClientLink>
          </div>
          <ul className="flex flex-col gap-4 border border-line bg-surface-0 p-4">
            {d.standards.map((m) => (
              <li key={m.key} className="flex flex-col gap-1.5">
                <span className="flex items-baseline justify-between gap-3 text-body-s">
                  <span>
                    {m.label} <span className="text-ink-muted">· {m.days} days</span>
                  </span>
                  <span className={`shrink-0 tabular-nums ${m.state === "slipped" ? "font-semibold text-error" : m.rate === null ? "text-ink-muted" : "font-semibold"}`}>{rateText(m)}</span>
                </span>
                <MetricBar m={m} />
                <span className="text-[12px] leading-[18px] text-ink-muted">{targetText(m)}</span>
              </li>
            ))}
          </ul>
          <LocalizedClientLink href="/seller/payouts" className="mt-3.5 flex flex-col gap-1.5 border border-line bg-surface-0 p-4 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
            <CapsLabel>Next payout</CapsLabel>
            <span className="text-[24px] font-medium leading-8 tabular-nums">{formatInr(d.next_payout?.amount ?? 0)}</span>
            <span className="text-[12px] leading-[18px] text-ink-muted">
              {!d.next_payout ? "Nothing due yet" : d.next_payout.hold ? "On hold, see why" : `${payoutDay(d.next_payout.day)} · after fees`}
            </span>
          </LocalizedClientLink>
        </section>
      </div>
    </div>
  )
}
