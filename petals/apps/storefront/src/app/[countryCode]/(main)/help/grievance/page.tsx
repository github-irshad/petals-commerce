import { metadataFor } from "@lib/util/seo"
import { getBrandConfig } from "@lib/data/brand-config"
import { retrieveCustomer } from "@lib/data/customer"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { BusinessDetails } from "@modules/help/business-details"
import { GrievanceForm } from "@modules/help/grievance-form"
import { GrievanceOfficer } from "@modules/help/grievance-officer"
import { orderMeta, recentOrders } from "@modules/help/order-choices"

export const generateMetadata = metadataFor({
  title: "Write to the grievance officer",
  description: "Complaints to our grievance officer are acknowledged within 48 hours and resolved within one month.",
  path: "/help/grievance",
})

/**
 * Grievance form (#47, Consumer Protection (E-Commerce) Rules 2020). Open to
 * everyone; signed-in shoppers can link one of their orders. `?order=` from
 * an order page preselects it (only if it is one of theirs).
 */
export default async function GrievancePage(props: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await props.searchParams
  const [brand, customer] = await Promise.all([getBrandConfig(), retrieveCustomer().catch(() => null)])
  const orders = customer ? await recentOrders() : []
  const list = Array.isArray(orders) ? orders : []
  const preselect = typeof order === "string" && list.some((o) => o.id === order) ? order : ""
  const name = [customer?.first_name, customer?.last_name].filter(Boolean).join(" ")

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 pb-14 pt-4 sm:px-8 sm:pb-16 sm:pt-6 lg:pb-24 lg:pt-8">
      <LocalizedClientLink href="/help" className="inline-flex min-h-10 items-center gap-1.5 self-start text-[12px] font-semibold uppercase leading-4 tracking-[0.12em] text-ink">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Help centre
      </LocalizedClientLink>
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-label uppercase text-ink-muted">Grievance officer</p>
        <h1 className="m-0 font-display text-[36px] font-semibold leading-[1.05] sm:text-[48px]">Write to the grievance officer</h1>
        <p className="m-0 text-body text-ink-muted">
          For anything we haven&apos;t put right. We acknowledge every complaint within 48 hours and resolve it within one month. For a problem with an order you can also{" "}
          <LocalizedClientLink href="/help/new" className="underline underline-offset-2">
            report a problem
          </LocalizedClientLink>
          ; it usually gets sorted faster.
        </p>
      </div>
      {orders === "error" && <p className="m-0 text-body-s text-ink-muted">We couldn&apos;t load your orders just now. You can still send your complaint and mention the order number.</p>}
      <GrievanceForm
        signedIn={!!customer && orders !== "signed_out"}
        orders={list.map((o) => ({ id: o.id, number: o.number, meta: orderMeta(o) }))}
        initial={{ name, email: customer?.email ?? "", phone: "", order_id: preselect }}
      />
      <GrievanceOfficer brand={brand} showFormLink={false} />
      <BusinessDetails brand={brand} />
    </div>
  )
}
