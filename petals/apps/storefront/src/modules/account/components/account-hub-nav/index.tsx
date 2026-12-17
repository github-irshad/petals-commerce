"use client"

import { useState } from "react"
import { useParams, usePathname } from "next/navigation"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { clx } from "@modules/ui/components/clx"
import SignOutDialog from "../sign-out-dialog"

/*
 * Account hub navigation (board #161, design: Account). Desktop: a 220 px
 * side nav with the shopper's name and number; phones and tablets: a row of
 * tabs that scrolls sideways. Help goes to the contact page until the
 * shopper help centre exists.
 */
const ICONS = {
  orders: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  wishlist: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
  addresses: "M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17v.3",
  out: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
} as const

const LINKS = [
  { key: "orders", label: "Orders", href: "/account/orders" },
  { key: "wishlist", label: "Wishlist", href: "/wishlist" },
  { key: "addresses", label: "Addresses", href: "/account/addresses" },
  { key: "profile", label: "Profile", href: "/account/profile" },
  { key: "help", label: "Help", href: "/contact" },
] as const

/** +919847012345 → +91 98470 12345 */
export const formatMobile = (phone?: string | null) =>
  phone && /^\+91\d{10}$/.test(phone) ? `+91 ${phone.slice(3, 8)} ${phone.slice(8)}` : phone ?? ""

function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  )
}

export default function AccountHubNav({ firstName, phone }: { firstName?: string | null; phone?: string | null }) {
  const path = usePathname()
  const { countryCode } = useParams<{ countryCode: string }>()
  const local = path.replace(new RegExp(`^/${countryCode}`), "") || "/"
  const isCurrent = (href: string) => local === href || local.startsWith(`${href}/`)
  const [signingOut, setSigningOut] = useState(false)
  const out = () => setSigningOut(true)

  return (
    <>
      <nav aria-label="Account" className="sticky top-6 hidden w-[220px] shrink-0 flex-col gap-1 lg:flex" data-testid="account-side-nav">
        <p className="mb-1 font-display text-[26px] font-semibold leading-8">Hi, {firstName || "there"}</p>
        <p className="mb-4 text-[13px] leading-5 text-ink-muted">{formatMobile(phone)}</p>
        {LINKS.map((l) => {
          const on = isCurrent(l.href)
          return (
            <LocalizedClientLink
              key={l.key}
              href={l.href}
              aria-current={on ? "page" : undefined}
              className={clx(
                "-mx-3 flex min-h-11 items-center gap-2.5 px-3 text-[14px] leading-5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink",
                on ? "bg-surface-200 font-semibold" : "hover:bg-surface-200"
              )}
            >
              <Glyph d={ICONS[l.key]} />
              <span>{l.label}</span>
            </LocalizedClientLink>
          )
        })}
        <button
          type="button"
          onClick={out}
          className="-mx-3 flex min-h-11 items-center gap-2.5 px-3 text-left text-[14px] leading-5 text-ink hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          data-testid="account-sign-out"
        >
          <Glyph d={ICONS.out} />
          <span>Sign out</span>
        </button>
      </nav>

      <nav aria-label="Account" className="-mx-4 flex gap-2 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:hidden" data-testid="account-tabs">
        {LINKS.map((l) => {
          const on = isCurrent(l.href)
          return (
            <LocalizedClientLink
              key={l.key}
              href={l.href}
              aria-current={on ? "page" : undefined}
              className={clx(
                "mr-3 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-1 text-[13px] leading-5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink",
                on ? "border-ink font-semibold" : "border-transparent"
              )}
            >
              {l.label}
            </LocalizedClientLink>
          )
        })}
        <button
          type="button"
          onClick={out}
          className="mr-3 inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-1 text-[13px] leading-5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        >
          Sign out
        </button>
      </nav>
      <SignOutDialog open={signingOut} onClose={() => setSigningOut(false)} />
    </>
  )
}
