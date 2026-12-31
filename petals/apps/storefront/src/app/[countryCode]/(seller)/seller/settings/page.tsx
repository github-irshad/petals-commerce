import Link from "next/link"
import { getDispatchSettings } from "@lib/seller/dispatch"
import { getAccountSettings, getNotificationSettings } from "@lib/seller/settings"
import { DispatchSettingsForm } from "@modules/seller/components/dispatch-settings-form"
import { SellerAppGate } from "@modules/seller/components/seller-app-gate"
import { BankSettings, BusinessSettings, CloseAccount, LoginSettings, NotificationSettingsForm, PickupSettings, PublicDetailsSettings } from "@modules/seller/components/settings-forms"
import { ErrorState, SessionExpiredState } from "@modules/ui"
import { clx } from "@modules/ui/components/clx"

export const metadata = { title: "Settings · Seller Centre" }

const TABS = [
  ["business", "Business"],
  ["bank", "Bank"],
  ["shipping", "Shipping and schedule"],
  ["notifications", "Notifications"],
  ["login", "Login and security"],
] as const

/** Seller Centre settings (design canvas "Settings"): dispatch (#116), business, bank, pickup, notifications, login (#131). */
export default async function SellerSettingsPage({ params, searchParams }: { params: Promise<{ countryCode: string }>; searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ countryCode }, { tab: asked }] = await Promise.all([params, searchParams])
  const tab = TABS.find(([k]) => k === asked)?.[0] ?? "shipping"
  const here = `/${countryCode}/seller/settings`
  const [account, dispatch, notifications] = await Promise.all([getAccountSettings(), tab === "shipping" ? getDispatchSettings() : null, tab === "notifications" ? getNotificationSettings() : null])
  const parts = [account, dispatch, notifications].filter((p) => p !== null)
  const error = parts.find((p) => p.state === "error")

  return (
    <SellerAppGate countryCode={countryCode}>
      <div className="flex max-w-[880px] flex-col gap-5">
        <h1 className="font-display text-display-l-phone sm:text-display-l">Settings</h1>
        <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
          <ul className="flex min-w-max gap-3">
            {TABS.map(([key, label]) => (
              <li key={key}>
                <Link
                  href={key === "shipping" ? here : `${here}?tab=${key}`}
                  aria-current={tab === key ? "page" : undefined}
                  className={clx("inline-flex min-h-11 items-center border-b-2 px-1.5 text-body-s", tab === key ? "border-ink font-semibold" : "border-transparent")}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {parts.some((p) => p.state === "expired") ? (
          <SessionExpiredState primary={{ label: "Sign in again", href: `/${countryCode}/seller/login?expired=1` }} />
        ) : error || account.state !== "ok" ? (
          <ErrorState primary={{ label: "Try again", href: tab === "shipping" ? here : `${here}?tab=${tab}` }}>{error?.state === "error" ? error.message : undefined}</ErrorState>
        ) : (
          <>
            {tab === "business" && (
              <>
                <BusinessSettings account={account.data} />
                <PublicDetailsSettings account={account.data} />
              </>
            )}
            {tab === "bank" && <BankSettings account={account.data} />}
            {tab === "shipping" && dispatch?.state === "ok" && (
              <>
                <p className="text-body-s text-ink-muted">These set each order&apos;s dispatch deadline and the delivery dates shoppers see.</p>
                <PickupSettings account={account.data} />
                <DispatchSettingsForm initial={dispatch.data} />
              </>
            )}
            {tab === "notifications" && notifications?.state === "ok" && <NotificationSettingsForm initial={notifications.data} canEdit={account.data.can_edit} />}
            {tab === "login" && (
              <>
                <LoginSettings account={account.data} />
                <CloseAccount account={account.data} />
              </>
            )}
          </>
        )}
      </div>
    </SellerAppGate>
  )
}
