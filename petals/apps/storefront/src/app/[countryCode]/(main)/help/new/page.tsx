import { Metadata } from "next"
import { getAuthHeaders } from "@lib/data/cookies"
import { retrieveCustomer } from "@lib/data/customer"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { orderMeta, recentOrders } from "@modules/help/order-choices"
import { ReportProblemForm } from "@modules/help/report-problem-form"
import { SessionExpiredState, StatePanel } from "@modules/ui"

export const metadata: Metadata = { title: "Report a problem", robots: { index: false } }

/**
 * Report a problem (#185). Signed-in shoppers only: the ticket is about
 * their own orders and we reply to their account's number or email.
 * `?order=` from an order page preselects it (only if it is theirs).
 */
export default async function ReportProblemPage(props: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await props.searchParams
  const hadSession = "authorization" in (await getAuthHeaders())
  const customer = hadSession ? await retrieveCustomer().catch(() => null) : null
  if (hadSession && !customer) return <SessionExpiredState />
  if (!customer) {
    return (
      <StatePanel icon="user" label="Report a problem" title="Sign in to report a problem." primary={{ label: "Sign in", href: "/account" }} secondary={{ label: "Help centre", href: "/help" }}>
        We&apos;ll find your orders and reply on your account&apos;s mobile number. Not a shopper with us, or can&apos;t sign in? Write to our grievance officer from the help centre.
      </StatePanel>
    )
  }
  const orders = await recentOrders()
  if (orders === "signed_out") return <SessionExpiredState />
  const list = Array.isArray(orders) ? orders : []
  const preselect = typeof order === "string" && list.some((o) => o.id === order) ? order : ""

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-4 pb-14 pt-4 sm:px-8 sm:pb-16 sm:pt-6 lg:pb-24 lg:pt-8">
      <LocalizedClientLink href="/help" className="inline-flex min-h-10 items-center gap-1.5 self-start text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Help centre
      </LocalizedClientLink>
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">Report a problem</h1>
        <p className="m-0 text-body text-ink-muted">Tell us what happened. A person reads every ticket.</p>
      </div>
      {orders === "error" && <p className="m-0 text-body-s text-ink-muted">We couldn&apos;t load your orders just now. You can still send this and mention the order number.</p>}
      <ReportProblemForm
        orders={list.map((o) => ({ id: o.id, number: o.number, meta: orderMeta(o) }))}
        initialOrder={preselect}
        hasEmail={!!customer.email}
        hasPhone={!!customer.phone}
      />
    </div>
  )
}
