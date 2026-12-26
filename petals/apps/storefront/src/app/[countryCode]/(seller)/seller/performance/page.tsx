import { getPerformance, type Performance, type PerformanceMetric, type PerformanceStep } from "@lib/seller/performance"
import { AppealForm } from "@modules/seller/components/appeal-form"
import { MetricBar, rateText, targetText } from "@modules/seller/components/metric-bar"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { ErrorState, Icon, SessionExpiredState } from "@modules/ui"
import { clx } from "@modules/ui/components/clx"

export const metadata = { title: "Performance · Seller Centre" }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })

const HEALTH: Record<Performance["health"], string> = {
  good: "Account health: good",
  slipping: "A number has slipped",
  warning: "Warning",
  restricted: "New listings restricted",
  paused: "Account paused",
  suspended: "Account suspended",
}
const LEVEL: Record<PerformanceStep["level"], string> = { warning: "Warning", restricted: "New listings restricted", paused: "Account paused", suspended: "Account suspended" }

const GROUPS: [string, string[]][] = [
  ["Customers · last 60 days", ["order_defect_rate", "replies_in_time"]],
  ["Shipping · last 30 days", ["late_dispatch", "seller_cancellations", "valid_tracking"]],
]

const STEPS = [
  ["Warning", "We tell you which number slipped, why, and how to fix it. Nothing changes yet."],
  ["Listings restricted", "You can't add new products until the number is back inside its target."],
  ["Paused", "No new orders. Send a short plan to fix it, and our team reviews your appeal within 3 working days."],
]

function goodText(p: Performance) {
  const counted = p.metrics.filter((m) => m.rate !== null)
  if (!counted.length) return "No orders to measure yet. Your numbers start with your first order."
  if (p.metrics.some((m) => m.state === "slipped")) return "A number is outside its target. Fix it before it leads to the next step."
  if (counted.some((m) => m.state === "too_few")) return `Too few orders to judge yet. Numbers count from ${p.min_orders} orders.`
  return "Every number is inside its target."
}

function Banner({ p }: { p: Performance }) {
  const good = p.health === "good"
  const a = p.active
  return (
    <section aria-label="Account health" className={clx("flex items-start gap-3.5 border bg-surface-0 p-4 sm:p-5", good ? "border-ink" : "border-error")}>
      <Icon name={good ? "check" : "alert"} size={26} className={clx("shrink-0", good ? "text-success" : "text-error")} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className={clx("text-label uppercase", good ? "text-success" : "text-error")}>{HEALTH[p.health]}</p>
        <p className="text-body">{a ? a.reason : goodText(p)}</p>
        {a && <p className="text-body-s text-ink-muted">Since {day(a.starts_at)}.</p>}
        {a?.appeal && (
          <p className="text-body-s">
            <strong className="font-semibold">{a.appeal.status === "open" ? "Your appeal is with our team." : "We looked at your appeal and the step stays."}</strong> {a.appeal.status === "open" ? "We answer within 3 working days." : a.appeal.note}
          </p>
        )}
        {a?.can_appeal && (p.can_edit ? <AppealForm actionId={a.id} /> : <p className="text-body-s text-ink-muted">Only the account owner can appeal.</p>)}
      </div>
    </section>
  )
}

function Metric({ m, minOrders }: { m: PerformanceMetric; minOrders: number }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-body-s font-medium">{m.label}</h3>
        <span className={clx("shrink-0 font-semibold tabular-nums", m.rate === null ? "text-body-s text-ink-muted" : "text-[20px] leading-6", m.state === "slipped" && "text-error", m.state === "ok" && "text-success")}>{rateText(m)}</span>
      </div>
      <MetricBar m={m} />
      <p className="text-[12px] leading-[18px] text-ink-muted">
        {targetText(m)} {m.help}
        {m.total > 0 && ` ${m.count} of ${m.total}.`}
        {m.state === "too_few" && ` Doesn't count until you have ${minOrders}.`}
      </p>
    </div>
  )
}

/** Seller Centre performance (design canvas "Performance", #129): health, each number against its target, steps and appeals. */
export default async function SellerPerformancePage({ params }: { params: Promise<{ countryCode: string }> }) {
  const { countryCode } = await params
  const r = await getPerformance()
  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[1040px] flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-display-l-phone sm:text-display-l">Performance</h1>
          <p className="text-body-s text-ink-muted">How customers experience your orders. Updated every morning.</p>
        </div>
        {r.state === "expired" ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/performance` }}>{r.message}</ErrorState>
        ) : (
          <>
            <Banner p={r.data} />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              {GROUPS.map(([title, keys]) => (
                <section key={title} className="flex flex-col gap-5 border border-line bg-surface-0 p-4 sm:p-6">
                  <h2 className="text-label uppercase">{title}</h2>
                  {r.data.metrics
                    .filter((m) => keys.includes(m.key))
                    .map((m) => (
                      <Metric key={m.key} m={m} minOrders={r.data.min_orders} />
                    ))}
                </section>
              ))}
            </div>
            <section aria-labelledby="slip-h" className="flex flex-col gap-3">
              <h2 id="slip-h" className="text-label uppercase">
                If a number slips
              </h2>
              <ol className="grid gap-3 sm:grid-cols-3">
                {STEPS.map(([title, text], i) => (
                  <li key={title} className="flex flex-col gap-1.5 border border-line bg-surface-0 p-4">
                    <span className="text-label uppercase text-ink-muted">Step {i + 1}</span>
                    <span className="text-body font-semibold">{title}</span>
                    <span className="text-body-s text-ink-muted">{text}</span>
                  </li>
                ))}
              </ol>
            </section>
            {r.data.history.length > 0 && (
              <section aria-labelledby="past-h" className="flex flex-col gap-3">
                <h2 id="past-h" className="text-label uppercase">
                  Earlier steps
                </h2>
                <ul className="border border-line bg-surface-0">
                  {r.data.history.map((h) => (
                    <li key={h.id} className="flex flex-col gap-1 border-b border-line p-4 text-body-s last:border-b-0">
                      <span className="font-semibold">
                        {LEVEL[h.level]} <span className="font-normal text-ink-muted">· {day(h.starts_at)} to {day(h.ended_at!)}</span>
                      </span>
                      <span>{h.reason}</span>
                      {h.ended_reason && <span className="text-ink-muted">Ended: {h.ended_reason}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </SellerAppGate>
  )
}
