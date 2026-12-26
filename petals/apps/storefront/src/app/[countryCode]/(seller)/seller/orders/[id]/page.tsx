import { notFound } from "next/navigation"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { whenIn } from "@lib/seller/orders"
import { getSellerPack } from "@lib/seller/pack"
import { PackAndShip } from "@modules/seller/components/pack-and-ship"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { ErrorState, SessionExpiredState } from "@modules/ui"

export const metadata = { title: "Pack and ship · Seller Centre" }

/** Which queue tab "Orders" goes back to. */
const TAB: Record<string, string> = { placed: "new", accepted: "to_pack", packed: "ready_to_ship", cancelled: "cancelled" }

/** Seller Centre "Pack and ship" (#115, design canvas "Seller-ship"). */
export default async function SellerOrderPage({ params }: { params: Promise<{ countryCode: string; id: string }> }) {
  const { countryCode, id } = await params
  const r = await getSellerPack(id)
  if (r.state === "not-found") notFound()
  const o = r.state === "ok" ? r.data.order : null
  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex flex-col gap-5">
        <LocalizedClientLink href={`/seller/orders?tab=${(o && TAB[o.status]) ?? "shipped"}`} className="inline-flex min-h-11 items-center self-start text-label uppercase text-ink">
          <span aria-hidden="true">←&nbsp;</span>Orders
        </LocalizedClientLink>
        {r.state === "ok" && o ? (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="break-words font-display text-display-l-phone sm:text-display-l">Pack and ship #{o.number}</h1>
              <p className="text-body-s text-ink-muted">
                {[
                  [o.customer.city, o.customer.postal_code].filter(Boolean).join(" "),
                  o.cod ? "Cash on delivery" : "Prepaid",
                  o.dispatch_by ? `${o.late ? "Late: was due" : "Dispatch by"} ${whenIn(o.dispatch_by)}` : o.label,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <PackAndShip data={r.data} />
          </>
        ) : r.state === "error" ? (
          <ErrorState primary={{ label: "Try again", href: `/${countryCode}/seller/orders/${id}` }}>{r.message}</ErrorState>
        ) : (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        )}
      </div>
    </SellerAppGate>
  )
}
