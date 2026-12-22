import Image from "next/image"
import { Metadata } from "next"
import { getOrderConfirmation, type ConfirmationPackage } from "@lib/data/checkout"
import { arrivalText } from "@lib/util/arrival"
import { ConfirmationPending } from "@modules/order/sbm/confirmation-pending"
import { formatInr, NotFoundState, SessionExpiredState, SuccessState } from "@modules/ui"

export const metadata: Metadata = {
  title: "Order placed",
  robots: { index: false },
}

type Props = { params: Promise<{ id: string; countryCode: string }> }

const list = (names: string[]) => (names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

function expected(packages: ConfirmationPackage[]) {
  const from = packages.map((p) => p.arrives_from).filter((d): d is string => !!d).sort()[0]
  const to = packages.map((p) => p.arrives_to).filter((d): d is string => !!d).sort().at(-1)
  return from && to ? arrivalText(from, to).replace(/^Arrives /, "").replace(/^by /, "by ") : null
}

/** "Order placed" (#177, design canvas "State · orderPlaced"): the order number, each package and what happens next. */
export default async function OrderConfirmedPage(props: Props) {
  const { id, countryCode } = await props.params
  const c = await getOrderConfirmation(id)
  // Signed out (e.g. after 30 idle minutes): sign in again, the order is safe.
  if (c === "signed_out") return <SessionExpiredState />
  if (!c) return <NotFoundState />

  const thanks = c.first_name ? `Thank you, ${c.first_name}.` : "Thank you."
  if (c.status === "pending") {
    return (
      <SuccessState label="Order placed" title={thanks} signed>
        <ConfirmationPending />
      </SuccessState>
    )
  }

  const sellers = Array.from(new Set(c.packages.map((p) => p.seller_name).filter((n): n is string => !!n)))
  const when = expected(c.packages)
  return (
    <div className="pb-16" data-testid="order-confirmed">
      <SuccessState
        label="Order placed"
        title={thanks}
        signed
        primary={{ label: "Track order", href: `/${countryCode}/account/orders` }}
        secondary={{ label: "Continue shopping", href: `/${countryCode}/store` }}
      >
        Order <span className="font-medium text-ink" data-testid="order-number">#{c.number}</span> is confirmed.{" "}
        {sellers.length ? `${list(sellers)} will pack and ship ${c.packages.length > 1 ? "their packages" : "it"}` : "Your order will be packed and shipped"}, and we&apos;ll send the tracking link by SMS.
        {when && ` Expected delivery: ${when}.`}
      </SuccessState>

      <section aria-label="Your packages" className="mx-auto flex w-full max-w-[640px] flex-col gap-3 px-4">
        {c.packages.length > 1 && (
          <p className="m-0 text-[14px] leading-[22px] text-ink-muted">Your order comes in {c.packages.length} packages, because each seller ships their own items.</p>
        )}
        {c.packages.map((p, i) => (
          <div key={i} className="flex flex-col gap-3 border border-line bg-surface-0 p-4" data-testid="confirmed-package">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="m-0 text-[14px] font-semibold leading-5">
                {c.packages.length > 1 ? `Package ${i + 1} · ` : ""}
                {[p.seller_name ?? "Verified seller", p.seller_city].filter(Boolean).join(", ")}
              </p>
              {p.arrives_from && p.arrives_to && <p className="m-0 text-[14px] leading-5">{arrivalText(p.arrives_from, p.arrives_to)}</p>}
            </div>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {p.items.map((it, j) => (
                <li key={j} className="flex items-center gap-3">
                  <span className="relative aspect-[4/5] w-12 shrink-0 overflow-hidden bg-photo-bg">
                    {it.thumbnail && <Image src={it.thumbnail} alt="" fill sizes="48px" className="object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] leading-[18px]">
                    {it.title}
                    <br />
                    <span className="text-ink-muted">{[it.variant, `Qty ${it.quantity}`].filter(Boolean).join(" · ")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="m-0 flex justify-between border-t border-line pt-3 text-[15px]">
          <span className="font-semibold">{c.cod ? "To pay on delivery" : "Paid"}</span>
          <span className="tabular-nums">{formatInr(c.total)}</span>
        </p>
      </section>
    </div>
  )
}
