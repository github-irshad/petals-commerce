import { getSellerHelp } from "@lib/seller/help"
import { dueDay, getGstr1, reportMonths, type Gstr1Summary, type Gstr1Table } from "@lib/seller/reports"
import { getFeeDocuments, getPayouts, payoutDay, type FeeDocument } from "@lib/seller/payouts"
import { PageFaqs } from "@modules/seller/components/help"
import { PayoutsView } from "@modules/seller/components/payouts-view"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { ErrorState, formatInr, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Payouts and tax · Seller Centre" }

const REPORTS: { title: string; text: string; files: [table: Gstr1Table, label: string][] }[] = [
  { title: "Every item sold", text: "Each line of every invoice and credit note, with HSN and GST. Start here to check the figures.", files: [["lines", "All lines"]] },
  { title: "Sales report · B2B", text: "Invoice by invoice, for buyers who gave a GSTIN (table 4A).", files: [["b2b", "B2B"]] },
  { title: "Sales report · B2C", text: "Sales to customers without a GSTIN, summed by state and rate (table 7). Orders over ₹1 lakh to another state are listed one by one (table 5).", files: [["b2cs", "B2C"], ["b2cl", "B2C large"]] },
  { title: "Credit notes", text: "Returns and cancellations (table 9B). Credits on small B2C sales are already taken off table 7.", files: [["cdnr", "B2B credits"], ["cdnur", "B2C large credits"]] },
  { title: "HSN summary", text: "Split into B2B and B2C, as GSTR-1 table 12 asks.", files: [["hsn_b2b", "HSN B2B"], ["hsn_b2c", "HSN B2C"]] },
  { title: "Other tables", text: "Sales with no GST (table 8), invoice numbers used (table 13) and sales through a marketplace (table 14).", files: [["exemp", "No GST"], ["docs", "Numbers used"], ["eco", "Marketplace"]] },
]
const H2 = "text-[11px] font-semibold uppercase leading-4 tracking-[0.16em]"
const BUTTON = "inline-flex min-h-11 items-center justify-center border border-ink px-4 text-[11px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"

/** Seller Centre payouts and tax (design canvas "Payouts and tax"): payouts and their statements (#121), our fee invoices (#123), GSTR-1 reports (#124). */
export default async function SellerPayoutsPage({ params, searchParams }: { params: Promise<{ countryCode: string }>; searchParams: Promise<{ month?: string; page?: string }> }) {
  const { countryCode } = await params
  const months = reportMonths()
  const { month: asked, page: askedPage } = await searchParams
  const page = /^[1-9]\d{0,3}$/.test(askedPage ?? "") ? Number(askedPage) : 1
  // Last month by default: it is the one to file.
  const month = months.find((m) => m.value === asked) ?? months[1]
  const [payouts, r, fees, help] = await Promise.all([getPayouts(page), getGstr1(month.value), getFeeDocuments(month.value), getSellerHelp("payouts")])

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[1040px] flex-col gap-7">
        <h1 className="font-display text-display-l-phone sm:text-display-l">Payouts and tax</h1>
        {payouts.state === "ok" ? (
          <PayoutsView data={payouts.data} page={page} />
        ) : payouts.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/payouts` }}>{payouts.message}</ErrorState>
        ) : null}
        <section aria-labelledby="tax-h" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="tax-h" className={H2}>
              Tax documents
            </h2>
            <form method="get" className="flex flex-wrap items-center gap-2.5 text-[13px] leading-5 text-ink-muted">
              <label htmlFor="tax-month">Month</label>
              <select key={month.value} id="tax-month" name="month" defaultValue={month.value} className="h-11 rounded-[2px] border border-line-strong bg-surface-0 px-3 text-[16px] leading-6 text-ink">
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <button type="submit" className={BUTTON}>
                Show
              </button>
            </form>
          </div>
          {r.state !== "expired" && <FeeDocuments documents={fees} label={month.label} current={month === months[0]} />}
          {r.state === "expired" ? (
            <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
          ) : r.state === "error" ? (
            <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/payouts?month=${month.value}` }}>{r.message}</ErrorState>
          ) : (
            <Reports report={r.report} label={month.label} current={month === months[0]} />
          )}
        </section>
      </div>
      <PageFaqs faqs={help.faqs} />
    </SellerAppGate>
  )
}

/** Our invoice to the seller for the month's fees, with its 18% GST to claim back. */
function FeeDocuments({ documents, label, current }: { documents: FeeDocument[] | null; label: string; current: boolean }) {
  if (!documents?.length) {
    return (
      <p className="border border-line bg-surface-0 px-4 py-3.5 text-[13px] leading-5 text-ink-muted">
        {!documents ? "We couldn't load your fee invoice. Please reload the page." : current ? `Your fee invoice for ${label} is made after the month ends.` : `No fee invoice for ${label}: no fees were charged, or it isn't ready yet.`}
      </p>
    )
  }
  return (
    <ul className="border border-line bg-surface-0">
      {documents.map((d) => {
        const title = d.type === "invoice" ? "Fee invoice" : "Fee credit note"
        return (
          <li key={d.id} className="flex flex-col gap-3.5 border-b border-line px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h3 className="text-[14px] font-semibold leading-5">
                {title} {d.number}
              </h3>
              <p className="text-[13px] leading-5 text-ink-muted">
                {payoutDay(d.date)} · {formatInr(d.total)}, with {formatInr(d.tax_total)} GST. {d.type === "invoice" ? "If you're registered for GST, your accountant can claim it back." : "Fees we gave back, for example for returned items."}
              </p>
            </div>
            <a href={`/api/seller/fee-documents/${d.id}`} aria-label={`Download ${title.toLowerCase()} ${d.number}, PDF`} className={BUTTON}>
              Download PDF
            </a>
          </li>
        )
      })}
    </ul>
  )
}

function Reports({ report, label, current }: { report: Gstr1Summary; label: string; current: boolean }) {
  const { totals } = report
  const gst = totals.igst + totals.cgst + totals.sgst
  if (report.rows.lines === 0) {
    return <p className="border border-line bg-surface-0 px-4 py-6 text-body-s text-ink-muted">No invoices or credit notes in {label}. If you file monthly, a nil GSTR-1 is still due.</p>
  }
  const problem = report.missing_hsn > 0 || report.checks.some((c) => !c.ok)
  return (
    <>
      <p role="status" className="bg-surface-200 px-4 py-3.5 text-[14px] leading-[22px]">
        <strong className="font-semibold">{current ? `${label} so far.` : `${label} is ready.`}</strong>{" "}
        {current ? "These figures change until the month ends. File from next month." : `If you file monthly, GSTR-1 is due by ${dueDay(report.month, 11)} and GSTR-3B by ${dueDay(report.month, 20)}.`}
      </p>
      {problem && (
        <p role="alert" className="border border-error bg-surface-0 px-4 py-3.5 text-[14px] leading-[22px] text-error">
          {report.missing_hsn > 0
            ? `${report.missing_hsn} sold ${report.missing_hsn === 1 ? "item has" : "items have"} no HSN code. Find them in "Every item sold", and add the code before you file.`
            : "The HSN summary doesn't match the sales tables. Please don't file yet: contact us and we'll check it."}
        </p>
      )}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          ["Sales before GST, after credits", formatInr(totals.taxable_value)],
          ["GST on them", formatInr(gst)],
          ["Documents", `${totals.invoices} ${totals.invoices === 1 ? "invoice" : "invoices"}, ${totals.credit_notes} ${totals.credit_notes === 1 ? "credit note" : "credit notes"}`],
        ].map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1 border border-line bg-surface-0 p-4">
            <dt className="text-[12px] leading-[18px] text-ink-muted">{k}</dt>
            <dd className="text-[18px] font-medium leading-6 tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <ul className="border border-line bg-surface-0">
        {REPORTS.map((d) => {
          const files = d.files.filter(([t]) => report.rows[t] > 0)
          return (
            <li key={d.title} className="flex flex-col gap-3.5 border-b border-line px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="mt-px shrink-0">
                  <path d="M7 3h7l5 5v13H7zM14 3v5h5" />
                </svg>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="text-[14px] font-semibold leading-5">{d.title}</h3>
                  <p className="text-[13px] leading-5 text-ink-muted">{d.text}</p>
                </div>
              </div>
              {files.length ? (
                <div className="flex shrink-0 flex-col gap-2 sm:items-stretch">
                  {files.map(([t, l]) => (
                    <a key={t} href={`/api/seller/reports/gstr1?month=${report.month}&table=${t}`} aria-label={`Download ${l}, ${label}, CSV`} className={BUTTON}>
                      {files.length > 1 ? `${l} CSV` : "Download CSV"}
                    </a>
                  ))}
                </div>
              ) : (
                <p className="shrink-0 text-[13px] leading-5 text-ink-muted">None this month</p>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-[12px] leading-[18px] text-ink-muted">
        Made from the invoices and credit notes issued in your name. The columns match the GST portal&apos;s offline tool. Older months stay here, so your accountant can pull any of them.
        {!report.operator_gstin && " Our GSTIN isn't in the files yet, so the marketplace GSTIN column is blank. Ask us for it before you file."}
      </p>
    </>
  )
}
