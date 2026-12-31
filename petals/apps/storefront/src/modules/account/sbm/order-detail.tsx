import Image from "next/image"
import type { OrderDetail } from "@lib/data/my-orders"
import type { TicketCard } from "@lib/data/tickets"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { arrivalText } from "@lib/util/arrival"
import { STATES } from "@lib/seller/rules"
import { SellerDetailsList } from "@modules/ui/components/seller-details"
import { formatInr } from "@modules/ui"
import { BADGE, cancelNote, undeliveredNote, dateIn, dayIn } from "./order-status"
import { CancelPackage } from "./cancel-package"
import { PackageReturnBlock } from "./package-return"

/*
 * Order detail (#182, design canvas "Account" detail): each seller package
 * with its status timeline, courier and tracking number once it ships, its
 * items with whether they can be returned, then the delivery address and
 * the payment. Return, cancel and invoice actions arrive with #183, #44 and
 * #90; until then the page says what to expect.
 */

const STATE_NAMES: Record<string, string> = Object.fromEntries(STATES)
const timeIn = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })

function returnNote(p: OrderDetail["packages"][number], returnable: boolean, why?: string | null) {
  if (!returnable) return why === "hygiene" ? "Not returnable once delivered (hygiene)" : "Not returnable"
  if (p.status === "cancelled") return null
  if (p.return_until) return `Return until ${dayIn(p.return_until)}`
  return `Returnable within ${p.return_window_days} ${p.return_window_days === 1 ? "day" : "days"} of delivery`
}

function stepWhen(p: OrderDetail["packages"][number], s: OrderDetail["packages"][number]["steps"][number]) {
  if (s.at) return timeIn(s.at)
  if (s.key === "delivered" && p.arrives_from && p.arrives_to) return arrivalText(p.arrives_from, p.arrives_to).replace(/^Arrives/, "Expected")
  return ""
}

export function OrderDetailView({ order, tickets = [] }: { order: OrderDetail; tickets?: TicketCard[] }) {
  const items = order.packages.reduce((a, p) => a + p.items.reduce((b, i) => b + i.quantity, 0), 0)
  const n = order.packages.length
  const paidBy = order.payment.method === "cod" ? "to pay on delivery" : "paid online"
  return (
    <div className="flex w-full flex-col gap-6" data-testid="order-detail">
      <LocalizedClientLink href="/account/orders" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        All orders
      </LocalizedClientLink>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[38px] font-semibold leading-[1.05] sm:text-[48px]" data-testid="order-number">
            Order #{order.number}
          </h1>
          <p className="m-0 text-[14px] leading-5 text-ink-muted">
            Placed on {dateIn(order.placed_at)} · {items} {items === 1 ? "item" : "items"}
            {n > 1 ? ` in ${n} packages` : ""} · {formatInr(order.payment.total)} {paidBy}
          </p>
        </div>
        <LocalizedClientLink href={`/help/new?order=${order.id}`} className="border-b border-ink pb-1 text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
          Report a problem
        </LocalizedClientLink>
      </div>

      {/* The shopper's tickets about this order (#93) */}
      {tickets.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border border-line bg-surface-0 px-4 py-3 text-[14px] leading-5" data-testid="order-tickets">
          <span className="text-label uppercase text-ink-muted">{tickets.length === 1 ? "Your ticket" : "Your tickets"}</span>
          {tickets.map((t) => (
            <LocalizedClientLink key={t.id} href={`/help/tickets/${t.id}`} className="text-ink underline underline-offset-2">
              #{t.reference} · {t.status_label}
            </LocalizedClientLink>
          ))}
        </div>
      )}

      {n > 1 && <p className="m-0 text-[14px] leading-[22px] text-ink-muted">Your order comes in {n} packages, because each seller ships their own items.</p>}

      {order.packages.map((p, i) => {
        const title = `${n > 1 ? `Package ${i + 1} · ` : ""}${[p.seller_name ?? "Verified seller", p.seller_city].filter(Boolean).join(", ")}`
        return (
          <article key={p.order_id} className="border border-line bg-surface-0" aria-label={title} data-testid="detail-package">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 bg-surface-200 px-5 py-3.5">
              <p className="m-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.16em]">{title}</p>
              <p className="m-0 text-[13px] leading-[18px] text-ink-muted">
                {p.tracking ? `${p.tracking.courier ? `${p.tracking.courier} · ` : ""}Tracking number ${p.tracking.number}` : p.status === "cancelled" ? "Cancelled" : "Tracking details appear when it ships"}
              </p>
            </div>
            <div className="flex flex-col gap-6 p-5 md:flex-row">
              <div className="flex flex-1 flex-col gap-3">
                <span className={`self-start rounded-soft px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] ${BADGE[p.status]}`} data-testid="package-status">
                  {p.label}
                </span>
                <ol aria-label={`Tracking for ${n > 1 ? `package ${i + 1}` : "your package"}`} className="m-0 flex list-none flex-col p-0">
                  {p.steps.map((s, j) => {
                    const current = s.done && !p.steps[j + 1]?.done
                    const last = j === p.steps.length - 1
                    return (
                      <li key={s.key} className="flex gap-3.5">
                        <span aria-hidden="true" className="flex w-3.5 shrink-0 flex-col items-center">
                          <span className={`mt-1 h-3 w-3 rounded-circle border ${s.done ? "border-ink" : "border-line-strong"} ${current ? "bg-cognac" : s.done ? "bg-ink" : "bg-surface-0"}`} />
                          {!last && <span className={`min-h-[22px] w-px flex-1 ${p.steps[j + 1]?.done ? "bg-ink" : "bg-line"}`} />}
                        </span>
                        <span className="flex flex-col pb-3.5">
                          <span className={`text-[14px] leading-5 ${current ? "font-semibold" : ""} ${s.done ? "text-ink" : "text-ink-muted"}`}>
                            {s.label}
                            <span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span>
                          </span>
                          <span className="text-[12px] leading-[18px] text-ink-muted">{stepWhen(p, s)}</span>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              </div>
              <div className="flex flex-1 flex-col gap-3.5">
                <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
                  {p.items.map((it) => {
                    const note = returnNote(p, it.returnable, it.not_returnable_reason)
                    return (
                      <li key={it.id} className="flex items-start gap-3.5" data-testid="detail-item">
                        <span className="relative aspect-[4/5] w-14 shrink-0 overflow-hidden bg-photo-bg">
                          {it.thumbnail && <Image src={it.thumbnail} alt="" fill sizes="56px" className="object-cover" />}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[14px] font-medium leading-5">{it.title}</span>
                          <span className="text-[12px] leading-[18px] text-ink-muted">{[it.variant, `Qty ${it.quantity}`].filter(Boolean).join(" · ")}</span>
                          {note && <span className="text-[12px] leading-[18px] text-ink-muted">{note}</span>}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                {p.tracking?.url && (
                  <>
                  <a
                    href={p.tracking.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center justify-center self-start border border-ink bg-ink px-5 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-surface-100"
                  >
                    Track on courier site<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  {/* Where it goes: a seller's own courier link is typed by the seller. */}
                  {URL.canParse(p.tracking.url) && <p className="m-0 break-all text-[12px] leading-[18px] text-ink-muted">Opens {new URL(p.tracking.url).hostname}</p>}
                  </>
                )}
                {/* GST invoice (#90): a plain link to our own download route (the session cookie stays HTTP-only) */}
                {p.invoice ? (
                  <a
                    href={`/api/orders/${order.id}/packages/${p.order_id}/invoice`}
                    download
                    className="inline-flex min-h-11 items-center justify-center self-start border border-ink px-5 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink"
                    data-testid="invoice-download"
                  >
                    Download GST invoice<span className="sr-only"> {p.invoice.number} (PDF)</span>
                  </a>
                ) : (
                  p.status !== "cancelled" && <p className="m-0 text-[12px] leading-[18px] text-ink-muted">The GST invoice for this package appears here once it ships.</p>
                )}
                {/* Cancel (#44) */}
                {cancelNote(p.cancel, order.payment.method === "cod") && (
                  <p className="m-0 text-[13px] leading-5" data-testid="cancel-note">
                    {cancelNote(p.cancel, order.payment.method === "cod")}
                  </p>
                )}
                {undeliveredNote(p.cancel) && <p className="m-0 text-[13px] leading-5" data-testid="undelivered-note">{undeliveredNote(p.cancel)}</p>}
                {p.refusal_charge && (
                  <p className="m-0 text-[13px] leading-5" data-testid="refusal-charge">
                    {p.refusal_charge.status === "owed"
                      ? `You refused this package, so its courier cost (${formatInr(p.refusal_charge.amount)}) is added to your next order. Think this is wrong? Report a problem above.`
                      : p.refusal_charge.status === "paid"
                        ? `You paid the courier cost of this refused package (${formatInr(p.refusal_charge.amount)}) with a later order.`
                        : "We won't charge you for the courier cost of this package."}
                  </p>
                )}
                {/* Return (#183, #45) */}
                <PackageReturnBlock orderId={order.id} packageId={p.order_id} ret={p.return} option={p.return_option} title={title} />
                {p.cancel && <CancelPackage orderId={order.id} packageId={p.order_id} title={title} cancel={p.cancel} cod={order.payment.method === "cod"} share={null} />}
              </div>
            </div>
            {p.seller_details && p.seller_name && (
              <details className="border-t border-line px-5" data-testid="seller-details">
                <summary className="flex min-h-11 cursor-pointer items-center text-[13px] leading-5 underline underline-offset-2">Seller details</summary>
                <div className="pb-5">
                  <SellerDetailsList name={p.seller_name} details={p.seller_details} />
                </div>
              </details>
            )}
          </article>
        )
      })}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section aria-labelledby="od-addr" className="flex flex-col gap-1.5 border border-line bg-surface-0 p-5">
          <h2 id="od-addr" className="m-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.16em] text-ink-muted">
            Delivering to
          </h2>
          {order.address ? (
            <p className="m-0 text-[14px] leading-[22px]">
              {order.address.name}
              <br />
              {order.address.address_1}
              {order.address.address_2 ? `, ${order.address.address_2}` : ""}
              <br />
              {order.address.city}, {STATE_NAMES[order.address.province] ?? order.address.province} {order.address.postal_code}
            </p>
          ) : (
            <p className="m-0 text-[14px] leading-[22px] text-ink-muted">No address on this order.</p>
          )}
        </section>
        <section aria-labelledby="od-pay" className="flex flex-col gap-2 border border-line bg-surface-0 p-5 text-[14px] leading-5">
          <h2 id="od-pay" className="m-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.16em] text-ink-muted">
            Payment
          </h2>
          <div className="flex justify-between">
            <span>Items</span>
            <span className="tabular-nums">{formatInr(order.payment.items)}</span>
          </div>
          <div className="flex justify-between text-ink-muted">
            <span>Delivery</span>
            <span className="tabular-nums">{order.payment.delivery === 0 ? "Free" : formatInr(order.payment.delivery)}</span>
          </div>
          {order.payment.cod_fee > 0 && (
            <div className="flex justify-between text-ink-muted">
              <span>Cash on delivery fee</span>
              <span className="tabular-nums">{formatInr(order.payment.cod_fee)}</span>
            </div>
          )}
          {(order.payment.refusal_charges ?? []).map((c) => (
            <div key={c.order_number} className="flex justify-between gap-3" data-testid="paid-refusal-charge">
              <span>Courier cost of refused order #{c.order_number}</span>
              <span className="tabular-nums">{formatInr(c.amount)}</span>
            </div>
          ))}
          {order.payment.discount > 0 && (
            <div className="flex justify-between text-success">
              <span>Discount</span>
              <span className="tabular-nums">− {formatInr(order.payment.discount)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-2 font-semibold">
            <span>{order.payment.method === "cod" ? "To pay on delivery" : "Paid online"}</span>
            <span className="tabular-nums" data-testid="order-total">
              {formatInr(order.payment.total)}
            </span>
          </div>
          <p className="m-0 text-[12px] leading-[18px] text-ink-muted">Includes GST</p>
        </section>
      </div>
    </div>
  )
}
