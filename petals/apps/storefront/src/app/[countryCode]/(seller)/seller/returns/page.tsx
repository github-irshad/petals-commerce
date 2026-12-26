import Image from "next/image"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { whenIn } from "@lib/seller/orders"
import { getSellerReturns, RETURN_TABS, RETURNS_PAGE_SIZE, type ReturnTab } from "@lib/seller/returns"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { EmptyState, ErrorState, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Returns · Seller Centre" }

const TAB_LABEL: Record<ReturnTab, string> = { to_review: "To answer", in_progress: "In progress", closed: "Closed" }
const EMPTY: Record<ReturnTab, [title: string, text: string]> = {
  to_review: ["No returns to answer", "When a shopper says an item is damaged, wrong or not like the photos, it shows here for your answer."],
  in_progress: ["No returns in progress", "Approved returns, and ones our team is looking at, show here."],
  closed: ["No closed returns", "Refunded, rejected and cancelled returns show here."],
}

/** Seller Centre returns (#127): requests to answer within 24 hours first, then every other return of the seller's orders. */
export default async function SellerReturnsPage({ params, searchParams }: { params: Promise<{ countryCode: string }>; searchParams: Promise<{ tab?: string; page?: string }> }) {
  const { countryCode } = await params
  const sp = await searchParams
  const tab = RETURN_TABS.includes(sp.tab as ReturnTab) ? (sp.tab as ReturnTab) : "to_review"
  const page = Math.max(1, Math.min(500, Number.parseInt(sp.page ?? "1", 10) || 1))
  const r = await getSellerReturns(tab, page)
  const link = (t: ReturnTab, p = 1) => `/seller/returns?tab=${t}${p > 1 ? `&page=${p}` : ""}`

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex flex-col gap-5">
        <h1 className="font-display text-display-l-phone sm:text-display-l">Returns</h1>
        {r.state === "expired" ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}${link(tab, page)}` }}>{r.message}</ErrorState>
        ) : (
          <>
            <nav aria-label="Return status" className="flex gap-2 overflow-x-auto border-b border-line [scrollbar-width:none]">
              {RETURN_TABS.map((t) => (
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
            {r.data.returns.length === 0 ? (
              <EmptyState label={TAB_LABEL[tab]} title={EMPTY[tab][0]} primary={{ label: "Back to dashboard", href: `/${countryCode}/seller/dashboard` }}>
                {EMPTY[tab][1]}
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-3">
                {r.data.returns.map((x) => {
                  const thumb = x.items.find((i) => i.thumbnail)?.thumbnail
                  return (
                    <li key={x.id}>
                      <LocalizedClientLink href={`/seller/returns/${x.id}`} className="flex items-start gap-4 border border-line bg-surface-0 p-4 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                        <span className="relative h-20 w-16 shrink-0 overflow-hidden bg-surface-200">{thumb && <Image src={thumb} alt="" fill sizes="64px" className="object-cover" />}</span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="text-[12px] leading-[18px] text-ink-muted">
                            #{x.order_number} · {whenIn(x.requested_at)}
                          </span>
                          {x.items.map((i) => (
                            <span key={i.id} className="flex flex-col">
                              <span className="break-words text-[14px] font-medium leading-5">
                                {[i.title, i.variant].filter(Boolean).join(", ")} × {i.quantity}
                              </span>
                              <span className="text-[13px] leading-5 text-ink-muted">{i.reason}</span>
                            </span>
                          ))}
                          <span className={`mt-1 self-start border px-2.5 py-0.5 text-[12px] leading-[18px] ${x.reply_by ? "border-ink font-semibold" : "border-line"}`}>{x.reply_by ? `Reply by ${whenIn(x.reply_by)}` : x.label}</span>
                        </span>
                      </LocalizedClientLink>
                    </li>
                  )
                })}
              </ul>
            )}
            {(page > 1 || r.data.count > RETURNS_PAGE_SIZE) && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-body-s">
                {page > 1 ? (
                  <LocalizedClientLink href={link(tab, page - 1)} className="min-h-11 content-center underline underline-offset-2">
                    Previous
                  </LocalizedClientLink>
                ) : (
                  <span />
                )}
                <span className="text-ink-muted">
                  Page {page} of {Math.max(1, Math.ceil(r.data.count / RETURNS_PAGE_SIZE))}
                </span>
                {page * RETURNS_PAGE_SIZE < r.data.count ? (
                  <LocalizedClientLink href={link(tab, page + 1)} className="min-h-11 content-center underline underline-offset-2">
                    Next
                  </LocalizedClientLink>
                ) : (
                  <span />
                )}
              </nav>
            )}
            <p className="text-[12px] leading-[18px] text-ink-muted">Answer within 24 hours, or our team decides for you. Size and fit returns are approved automatically.</p>
          </>
        )}
      </div>
    </SellerAppGate>
  )
}
