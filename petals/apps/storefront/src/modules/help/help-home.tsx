import Image from "next/image"
import type { BrandConfig } from "@lib/data/brand-config"
import type { HelpFaq, HelpTopic } from "@lib/data/help"
import type { OrderCard } from "@lib/data/my-orders"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { BADGE, dateIn, dayIn } from "@modules/account/sbm/order-status"

/*
 * Help centre pieces (#184, design canvas "Help" home). Server-rendered;
 * the questions open with <details>, so they work without JavaScript.
 */

const caps = "m-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.16em]"
const btn = "inline-flex min-h-10 items-center border border-ink px-3.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"

export const TOPIC_TILES: { key: HelpTopic; title: string; text: string; icon: string }[] = [
  { key: "orders", title: "Orders and delivery", text: "Tracking, delays, split packages", icon: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10" },
  { key: "returns", title: "Returns and refunds", text: "What can be returned, refund timing", icon: "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" },
  { key: "payments", title: "Payments and COD", text: "UPI, cards, failed payments, cash on delivery", icon: "M3 6h18v12H3zM3 10h18M7 15h3" },
  { key: "account", title: "Account and sign-in", text: "Codes not arriving, changing your number", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" },
  { key: "lab-reports", title: "Lab reports and safety", text: "Reading reports, reactions", icon: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" },
  { key: "selling", title: "Selling on Selected by Mike", text: "How to apply, documents", icon: "M4 9l1-5h14l1 5M4 9v11h16V9M4 9h16M9 20v-6h6v6" },
]

function Glyph({ d, size = 24 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  )
}

export function HelpSearch({ q }: { q: string }) {
  return (
    <section className="flex flex-col gap-4 bg-surface-200 px-4 py-8 sm:items-center sm:px-12 sm:py-16 sm:text-center">
      <p className={`${caps} text-ink-muted`}>Help centre</p>
      <h1 className="m-0 font-display text-[40px] font-semibold leading-[1.05] sm:text-[64px]">How can we help?</h1>
      {/* A plain GET form: works before JavaScript loads and keeps the search in the URL. */}
      <form role="search" action="" method="get" className="flex w-full max-w-[560px] gap-2">
        <label htmlFor="hq" className="sr-only">
          Search help
        </label>
        <input
          id="hq"
          name="q"
          type="search"
          defaultValue={q}
          minLength={2}
          maxLength={80}
          placeholder={'Try "refund", "COD" or "lab report"'}
          className="h-[52px] min-w-0 flex-1 rounded-sm border border-line-strong bg-surface-0 px-4 text-[15px] leading-6 text-ink placeholder:text-ink-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        />
        <button type="submit" aria-label="Search help" className="flex h-[52px] w-[52px] shrink-0 items-center justify-center border border-ink bg-ink text-surface-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
          <Glyph d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" size={20} />
        </button>
      </form>
    </section>
  )
}

export function Questions({ faqs, title, id }: { faqs: HelpFaq[]; title: string; id: string }) {
  return (
    <section aria-labelledby={id} className="flex max-w-[880px] flex-col gap-1.5">
      <h2 id={id} className="m-0 mb-2 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">
        {title}
      </h2>
      <div className="border-t border-ink">
        {faqs.map((f, i) => (
          <details key={f.id} className="group border-b border-line" open={i === 0} data-testid="help-question">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[15px] font-medium leading-[22px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink [&::-webkit-details-marker]:hidden">
              <span>{f.question}</span>
              <span aria-hidden="true" className="shrink-0 text-[20px] font-normal group-open:hidden">
                +
              </span>
              <span aria-hidden="true" className="hidden shrink-0 text-[20px] font-normal group-open:inline">
                −
              </span>
            </summary>
            <p className="m-0 max-w-[720px] whitespace-pre-line pb-[18px] text-[15px] leading-6 text-ink-muted">{f.answer}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

export function Topics({ current }: { current?: HelpTopic }) {
  return (
    <section aria-labelledby="tp-h" className="flex flex-col gap-3.5">
      <h2 id="tp-h" className={caps}>
        Browse by topic
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TOPIC_TILES.map((t) => (
          <LocalizedClientLink
            key={t.key}
            href={`/help?topic=${t.key}`}
            aria-current={current === t.key ? "page" : undefined}
            className={`flex items-start gap-3.5 border bg-surface-0 p-[18px] text-ink no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${current === t.key ? "border-ink" : "border-line"}`}
          >
            <Glyph d={t.icon} />
            <span className="flex flex-col gap-0.5">
              <span className="text-[15px] font-semibold leading-[22px]">{t.title}</span>
              <span className="text-[13px] leading-5 text-ink-muted">{t.text}</span>
            </span>
          </LocalizedClientLink>
        ))}
      </div>
    </section>
  )
}

function orderLine(o: OrderCard) {
  const p = o.packages[0]
  const sellers = o.packages.map((x) => x.seller_name).filter((s, i, all): s is string => !!s && all.indexOf(s) === i)
  const when = p?.status === "delivered" && p.delivered_at ? `Delivered ${dateIn(p.delivered_at, false)}` : p?.arrives_to && ["placed", "accepted", "packed", "shipped"].includes(p.status) ? `Arrives by ${dayIn(p.arrives_to)}` : ""
  return [`Order #${o.number}`, sellers.length === 1 ? sellers[0] : sellers.length > 1 ? `${sellers.length} sellers` : "", when].filter(Boolean).join(" · ")
}

export function RecentOrders({ orders }: { orders: OrderCard[] }) {
  return (
    <section aria-labelledby="ro-h" className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ro-h" className={caps}>
          Help with a recent order
        </h2>
        <LocalizedClientLink href="/account/orders" className="text-[13px] leading-5 text-ink underline underline-offset-2">
          All your orders
        </LocalizedClientLink>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {orders.map((o) => {
          const p = o.packages[0]
          const items = o.packages.flatMap((x) => x.items)
          const thumb = items.find((i) => i.thumbnail)?.thumbnail
          return (
            <article key={o.id} className="flex items-start gap-3.5 border border-line bg-surface-0 p-[18px]" data-testid="help-recent-order">
              <span className="relative aspect-[4/5] w-14 shrink-0 overflow-hidden bg-photo-bg">{thumb && <Image src={thumb} alt="" fill sizes="56px" className="object-cover" />}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {p && <span className={`self-start rounded-soft px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] ${BADGE[p.status]}`}>{p.label}</span>}
                <span className="truncate text-[14px] font-medium leading-5">{items.map((i) => i.title).join(", ")}</span>
                <span className="text-[12px] leading-[18px] text-ink-muted">{orderLine(o)}</span>
                <div className="flex flex-wrap gap-2 pt-2">
                  <LocalizedClientLink href={`/account/orders/details/${o.id}`} className={`${btn} bg-ink text-surface-100`}>
                    {p?.status === "delivered" ? "See order" : "Track"}
                  </LocalizedClientLink>
                  <LocalizedClientLink href={`/help/new?order=${o.id}`} className={`${btn} text-ink`}>
                    Report a problem
                  </LocalizedClientLink>
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

/** "+919847012345" → wa.me link and "+91 98470 12345"; anything else is not shown. */
export function whatsappOf(n: string | null | undefined) {
  const m = /^\+91([6-9]\d{9})$/.exec(n ?? "")
  return m ? { href: `https://wa.me/91${m[1]}`, label: `+91 ${m[1].slice(0, 5)} ${m[1].slice(5)}` } : null
}

export function StillNeedHelp({ brand, signedIn = false, title = "Still need help?", showContactLink = true }: { brand: BrandConfig | null; signedIn?: boolean; title?: string; showContactLink?: boolean }) {
  const cards: { title: string; text: string; cta: string; href: string; icon: string; primary?: boolean; external?: boolean }[] = [
    { title: "Raise a ticket", text: "Best for order problems. A person reads every ticket and keeps it all in one place.", cta: "Report a problem", href: "/help/new", icon: "M4 5h16v11H8l-4 4zM8 9h8M8 12h5", primary: true },
  ]
  // WhatsApp only when brand settings have a number for it (#93).
  const wa = whatsappOf(brand?.support_whatsapp)
  if (wa) cards.push({ title: "WhatsApp", text: `${wa.label}. Quick questions and order status.`, cta: "Chat on WhatsApp", href: wa.href, icon: "M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z", external: true })
  if (brand?.support_email) cards.push({ title: "Email", text: brand.support_email, cta: "Send an email", href: `mailto:${brand.support_email}`, icon: "M3 6h18v12H3zM3 7l9 6 9-6", external: true })
  if (brand?.support_phone) cards.push({ title: "Call us", text: brand.support_phone, cta: "Call", href: `tel:${brand.support_phone.replace(/[^\d+]/g, "")}`, icon: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2", external: true })
  return (
    <section aria-labelledby="ct-h" className="flex flex-col gap-3.5">
      <h2 id="ct-h" className="m-0 font-display text-[30px] font-semibold leading-[1.1] sm:text-[38px]">
        {title}
      </h2>
      <div className={`grid grid-cols-1 gap-3 ${cards.length > 3 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}`}>
        {cards.map((c) => {
          const cls = `${btn} min-h-11 self-start px-[18px] ${c.primary ? "bg-ink text-surface-100" : "bg-transparent text-ink"}`
          return (
            <div key={c.title} className={`flex flex-col gap-2 border bg-surface-0 p-5 ${c.primary ? "border-ink" : "border-line"}`}>
              <Glyph d={c.icon} />
              <p className="m-0 text-[15px] font-semibold leading-[22px]">{c.title}</p>
              <p className="m-0 flex-1 break-words text-[13px] leading-5 text-ink-muted">{c.text}</p>
              {c.external ? (
                <a href={c.href} className={cls} {...(c.href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  {c.cta}
                </a>
              ) : (
                <LocalizedClientLink href={c.href} className={cls}>
                  {c.cta}
                </LocalizedClientLink>
              )}
            </div>
          )
        })}
      </div>
      <p className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-[13px] leading-5 text-ink-muted">
        {signedIn && (
          <LocalizedClientLink href="/help/tickets" className="text-ink underline underline-offset-2">
            View my tickets
          </LocalizedClientLink>
        )}
        {showContactLink && (
          <LocalizedClientLink href="/contact" className="text-ink underline underline-offset-2">
            All the ways to contact us
          </LocalizedClientLink>
        )}
      </p>
    </section>
  )
}
