"use client"

import { usePathname } from "next/navigation"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { MORE, SELLER_SECTIONS, sectionFor, TAB_KEYS } from "./seller-nav"

function Glyph({ d, size }: { d: string; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  )
}

/** Side nav on large screens (design: 232 px, current page shaded). */
export function SellerSideNav() {
  const current = sectionFor(usePathname())
  return (
    <nav aria-label="Seller Centre" className="hidden w-[232px] shrink-0 flex-col gap-0.5 border-r border-line px-4 py-6 lg:flex">
      {SELLER_SECTIONS.map((s) => {
        const on = s.key === current
        return (
          <LocalizedClientLink
            key={s.key}
            href={s.href}
            aria-current={on ? "page" : undefined}
            className={`flex min-h-11 items-center gap-2.5 px-3 text-[14px] leading-5 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${on ? "bg-surface-200 font-semibold" : "hover:bg-surface-200"}`}
          >
            <Glyph d={s.icon} size={18} />
            <span>{s.label}</span>
          </LocalizedClientLink>
        )
      })}
    </nav>
  )
}

/** Bottom tab bar on phones and tablets: Home, Orders, Products, Returns, More. */
export function SellerTabBar() {
  const current = sectionFor(usePathname())
  const inMore = !TAB_KEYS.includes(current)
  const tabs: { key: string; label: string; short?: string; href: string; icon: string }[] = [...SELLER_SECTIONS.filter((s) => TAB_KEYS.includes(s.key)), MORE]
  return (
    <nav aria-label="Seller Centre" className="sticky bottom-0 z-10 grid grid-cols-5 border-t border-line bg-surface-100 lg:hidden">
      {tabs.map((s) => {
        const on = s.key === "more" ? inMore : s.key === current
        return (
          <LocalizedClientLink
            key={s.key}
            href={s.href}
            aria-current={on ? "page" : undefined}
            className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] leading-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${on ? "font-semibold text-ink" : "text-ink-muted"}`}
          >
            <Glyph d={s.icon} size={20} />
            <span>{s.short ?? s.label}</span>
          </LocalizedClientLink>
        )
      })}
    </nav>
  )
}
