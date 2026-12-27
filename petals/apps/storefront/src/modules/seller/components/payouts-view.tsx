import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { formatInr } from "@modules/ui"
import { payoutDay, PAYOUTS_PER_PAGE, type Payout, type PayoutHold, type SellerPayouts } from "@lib/seller/payouts"

const H2 = "text-[11px] font-semibold uppercase leading-4 tracking-[0.16em]"
const HEAD = "px-3 py-2.5 text-left text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink-muted first:pl-4 last:pr-4"
const CELL = "px-3 py-3 first:pl-4 last:pr-4"
const LINK = "text-ink underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"

const HOLD: Record<PayoutHold, { text: string; href?: string; link?: string }> = {
  bank_check: { text: "Payouts are on hold while we check your new bank account. What you earn stays on your account and is paid once the check is done.", href: "/seller/settings?tab=bank", link: "See your bank account" },
  no_bank: { text: "Add a bank account so we can pay you.", href: "/seller/settings?tab=bank", link: "Add bank account" },
  suspended: { text: "Payouts are on hold while your account is suspended." },
}
const STATUS: Record<Payout["status"], string> = { scheduled: "On its way", processing: "On its way", paid: "Paid", failed: "Didn't go through, we're on it" }
const orders = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`
const signed = (n: number) => (n < 0 ? `−${formatInr(-n)}` : formatInr(n))

/** Next payout, what is on hold, and past payouts with their statements (design canvas "Payouts and tax", #121). */
export function PayoutsView({ data, page }: { data: SellerPayouts; page: number }) {
  const { next, on_hold, hold } = data
  const pages = Math.ceil(data.count / PAYOUTS_PER_PAGE)
  return (
    <>
      {hold && (
        <p role="status" className="border border-ink bg-surface-0 px-4 py-3.5 text-body-s">
          {HOLD[hold].text}{" "}
          {HOLD[hold].href && (
            <LocalizedClientLink href={HOLD[hold].href} className={LINK}>
              {HOLD[hold].link}
            </LocalizedClientLink>
          )}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <section aria-label="Next payout" className="flex flex-col gap-1.5 border border-ink bg-surface-0 p-5">
          <h2 className="text-[12px] leading-[18px] text-ink-muted">Next payout{next && !hold ? ` · ${payoutDay(next.day)}` : ""}</h2>
          <p className="text-[36px] font-medium leading-10 tabular-nums">{next ? formatInr(next.amount) : formatInr(0)}</p>
          <p className="text-[12px] leading-[18px] text-ink-muted">
            {next ? `For ${orders(next.orders)}, after fees and TCS${data.bank_last4 ? ` · to your account ending ${data.bank_last4}` : ""}` : "Nothing is due yet. An order is paid once its return window has closed."}
          </p>
          {data.balance < 0 && <p className="text-[12px] leading-[18px] text-ink">You owe {formatInr(-data.balance)} for returns after a payout. It comes off your next payouts.</p>}
        </section>
        <section aria-label="On hold" className="flex flex-col gap-1.5 border border-line bg-surface-0 p-5">
          <h2 className="text-[12px] leading-[18px] text-ink-muted">On hold</h2>
          <p className="text-[36px] font-medium leading-10 tabular-nums">{signed(on_hold.amount)}</p>
          <p className="text-[12px] leading-[18px] text-ink-muted">
            {on_hold.orders ? `${orders(on_hold.orders)} not yet delivered, being returned, or inside the return window${on_hold.more ? " (your oldest 300 open orders)" : ""}` : "No open orders"}
          </p>
        </section>
      </div>

      <section aria-labelledby="pay-h" className="flex flex-col gap-2.5">
        <h2 id="pay-h" className={H2}>
          Past payouts
        </h2>
        {data.payouts.length === 0 ? (
          <p className="border border-line bg-surface-0 px-4 py-6 text-body-s text-ink-muted">{page > 1 ? "No more payouts." : "No payouts yet. Each one shows here with a statement, order by order."}</p>
        ) : (
          <div className="overflow-x-auto border border-line bg-surface-0" tabIndex={0} role="region" aria-labelledby="pay-h">
            <table className="w-full min-w-[820px] text-[14px] leading-5 tabular-nums">
              <thead className="border-b border-ink">
                <tr>
                  {["Date", "Orders", "Sales", "Fees", "TCS and other", "Paid to you", "Status", "Statement"].map((h) => (
                    <th key={h} scope="col" className={HEAD}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.payouts.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-b-0">
                    <td className={CELL}>{payoutDay(p.day)}</td>
                    <td className={CELL}>{p.orders}</td>
                    <td className={CELL}>{signed(p.sales)}</td>
                    <td className={CELL}>{signed(p.fees)}</td>
                    <td className={CELL}>{signed(p.other)}</td>
                    <td className={`${CELL} font-semibold`}>{formatInr(p.amount)}</td>
                    <td className={CELL}>
                      {STATUS[p.status]}
                      {p.reference && <span className="block text-[12px] leading-[18px] text-ink-muted">Ref {p.reference}</span>}
                    </td>
                    <td className={CELL}>
                      <a href={`/api/seller/payouts/${p.id}/statement`} aria-label={`Download the statement of ${payoutDay(p.day)}, CSV`} className={`inline-flex min-h-11 items-center ${LINK}`}>
                        Statement
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(pages > 1 || page > 1) && (
          <nav aria-label="Past payouts pages" className="flex items-center gap-4 text-body-s">
            {page > 1 && (
              <LocalizedClientLink href={`/seller/payouts?page=${page - 1}`} className={`inline-flex min-h-11 items-center ${LINK}`}>
                Newer
              </LocalizedClientLink>
            )}
            <span className="text-ink-muted">
              Page {page} of {Math.max(pages, 1)}
            </span>
            {page < pages && (
              <LocalizedClientLink href={`/seller/payouts?page=${page + 1}`} className={`inline-flex min-h-11 items-center ${LINK}`}>
                Older
              </LocalizedClientLink>
            )}
          </nav>
        )}
      </section>
    </>
  )
}
