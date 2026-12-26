import { notFound } from "next/navigation"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { whenIn } from "@lib/seller/orders"
import { getSellerReturn, type SellerReturnDetail } from "@lib/seller/returns"
import { Note } from "@modules/seller/components/form-bits"
import { ReturnDecision } from "@modules/seller/components/return-decision"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { ErrorState, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Return request · Seller Centre" }

const RISK = { low: "Low return risk", medium: "Medium return risk: our team checks this one", high: "High return risk: our team checks this one" }
const TO_REVIEW = ["requested"]
const CLOSED = ["rejected", "refunded", "cancelled", "closed"]
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`
const monthOf = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })

/** What happened, once the seller can't (or needn't) answer any more. */
function outcome(r: SellerReturnDetail): string {
  if (r.status === "requested") return "The time to reply has passed. Our team will decide this return."
  if (r.status === "team_review") return r.seller_decision === "rejected" ? "You rejected this return. Our team is taking a second look and will decide." : "Our team is looking at this return. You don't need to do anything."
  if (r.status === "approved") return r.seller_decision === "approved" ? "You approved this return. We arrange the pickup next." : "This return is approved. We arrange the pickup next."
  return `${r.label}.`
}

/** Seller Centre "Return review" (#127, design canvas "Seller-return"). */
export default async function SellerReturnPage({ params }: { params: Promise<{ countryCode: string; id: string }> }) {
  const { countryCode, id } = await params
  const r = await getSellerReturn(id)
  if (r.state === "not-found") notFound()
  const d = r.state === "ok" ? r.data : null
  const tab = !d || TO_REVIEW.includes(d.status) ? "to_review" : CLOSED.includes(d.status) ? "closed" : "in_progress"
  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[880px] flex-col gap-5">
        <LocalizedClientLink href={`/seller/returns?tab=${tab}`} className="inline-flex min-h-11 items-center self-start text-label uppercase text-ink">
          <span aria-hidden="true">←&nbsp;</span>Returns
        </LocalizedClientLink>
        {d ? (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="break-words font-display text-display-l-phone sm:text-display-l">Return request #{d.order_number}</h1>
              <p className="text-body-s text-ink-muted">
                {[plural(d.items.reduce((n, i) => n + i.quantity, 0), "item"), `Requested ${whenIn(d.requested_at)}`, d.can_decide && d.reply_by ? `Reply by ${whenIn(d.reply_by)}` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="grid items-start gap-4 md:grid-cols-2">
              <section className="flex flex-col gap-4 border border-line bg-surface-0 p-4">
                <h2 className="text-label uppercase text-ink-muted">Customer&apos;s reason</h2>
                {d.items.map((i) => (
                  <div key={i.id} className="flex flex-col gap-1.5">
                    <p className="break-words text-[13px] leading-5 text-ink-muted">
                      {[i.title, i.variant].filter(Boolean).join(", ")} × {i.quantity}
                      {i.sku ? ` · SKU ${i.sku}` : ""}
                    </p>
                    <p className="text-[15px] font-semibold leading-[22px]">{i.reason}</p>
                    {i.note && <p className="break-words text-body-s text-ink-muted">&ldquo;{i.note}&rdquo;</p>}
                    {i.photo_ids.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {i.photo_ids.map((p, n) => (
                          <a key={p} href={`/api/seller/returns/${d.id}/photos/${p}`} target="_blank" rel="noopener noreferrer" className="block h-[88px] w-[88px] bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                            {/* Private photo behind the seller's sign-in: the image optimiser can't (and mustn't) cache it. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/api/seller/returns/${d.id}/photos/${p}`} alt={`Photo ${n + 1} of ${i.title} from the customer`} width={88} height={88} loading="lazy" className="h-full w-full object-cover" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </section>
              <section className="flex flex-col gap-2 border border-line bg-surface-0 p-4 text-body-s">
                <h2 className="text-label uppercase text-ink-muted">Customer history</h2>
                <p>{[d.customer.since ? `Customer since ${monthOf(d.customer.since)}` : null, plural(d.customer.orders, "order"), plural(d.customer.other_returns, "other return")].filter(Boolean).join(" · ")}</p>
                <p className={d.customer.risk === "low" ? "text-success" : "text-ink"}>{RISK[d.customer.risk]}</p>
                <p className="text-ink-muted">If the item really differs from your photos, update them so this doesn&apos;t happen again.</p>
              </section>
            </div>
            {d.can_decide ? (
              <ReturnDecision returnId={d.id} />
            ) : (
              <div className="flex flex-col gap-3">
                <Note>{outcome(d)}</Note>
                {d.seller_note && <p className="break-words text-body-s text-ink-muted">Your reason: {d.seller_note}</p>}
                {d.team_note && <p className="break-words text-body-s text-ink-muted">Our team&apos;s reason: {d.team_note}</p>}
              </div>
            )}
          </>
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/returns/${id}` }}>{r.message}</ErrorState>
        ) : (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        )}
      </div>
    </SellerAppGate>
  )
}
