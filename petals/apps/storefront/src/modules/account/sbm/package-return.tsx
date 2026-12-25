"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { cancelReturn } from "@lib/data/returns"
import type { PackageReturn, ReturnOption } from "@lib/data/my-orders"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Button, buttonClasses, formatInr, useOnline } from "@modules/ui"
import { dateIn, dayIn } from "./order-status"

/*
 * A package's return on the order detail (#183, #45): the Return button and
 * "Return until" date while the window is open, then the return's step
 * (lifecycles §6 labels), the items, the refund and, before pickup, Cancel
 * return. No pickup or refund time is promised.
 */
export function PackageReturnBlock({ orderId, packageId, ret, option, title }: { orderId: string; packageId: string; ret: PackageReturn | null | undefined; option: ReturnOption | undefined; title: string }) {
  const router = useRouter()
  const online = useOnline()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string>()
  const [confirm, setConfirm] = useState(false)
  const showReturn = ret && ret.status !== "cancelled"

  return (
    <div className="flex flex-col gap-2" data-testid="package-return">
      {showReturn && (
        <div className="flex flex-col gap-1 border-l-2 border-ink pl-3 text-[13px] leading-5">
          <p className="m-0 font-semibold">{ret.label}</p>
          {ret.status === "rejected" && ret.note && <p className="m-0 text-ink-muted">{ret.note}</p>}
          <p className="m-0 text-ink-muted">{ret.items.map((i) => `${i.quantity} × ${i.reason}`).join(" · ")}</p>
          {ret.refund && (
            <p className="m-0 text-ink-muted">
              {ret.refund.status === "refunded"
                ? `${formatInr(ret.refund.amount)} refunded${ret.refund.refunded_at ? ` on ${dateIn(ret.refund.refunded_at)}` : ""}`
                : `${formatInr(ret.refund.amount)} on the way`}
              {ret.refund_method === "upi" ? ` to UPI ending ${ret.upi_last4 ?? ""}` : " to your original payment method"}
            </p>
          )}
          {ret.can_cancel &&
            (confirm ? (
              <div className="mt-1 flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  pending={pending}
                  pendingLabel="Cancelling…"
                  onClick={() => {
                    setError(undefined)
                    if (!online) return setError("You're offline. Connect to the internet and try again.")
                    start(async () => {
                      const r = await cancelReturn(ret.id)
                      if (!r.ok) return setError(r.message)
                      setConfirm(false)
                      router.refresh()
                    })
                  }}
                >
                  Yes, cancel return
                </Button>
                <Button variant="link" onClick={() => setConfirm(false)} disabled={pending}>
                  Keep it
                </Button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirm(true)} className="mt-1 min-h-11 self-start text-[12px] font-semibold uppercase tracking-[0.12em] underline underline-offset-2">
                Cancel return<span className="sr-only"> for {title}</span>
              </button>
            ))}
          {error && <p role="alert" className="m-0 text-error">{error}</p>}
        </div>
      )}
      {option?.can_return && (
        <div className="flex flex-wrap items-center gap-3">
          <LocalizedClientLink href={`/account/orders/details/${orderId}/return/${packageId}`} className={buttonClasses("outline")} data-testid="return-button">
            Return<span className="sr-only"> items from {title}</span>
          </LocalizedClientLink>
          {option.return_until && <span className="text-[12px] leading-[18px] text-ink-muted">Return until {dayIn(option.return_until)}</span>}
        </div>
      )}
    </div>
  )
}
