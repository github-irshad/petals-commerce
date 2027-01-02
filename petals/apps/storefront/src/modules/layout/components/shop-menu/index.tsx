"use client"

import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon } from "@modules/ui"

export type NavLink = { label: string; href: string; children?: NavLink[] }

/**
 * Phone and tablet menu (design canvas, Home at 393/820): a menu button that
 * opens the main categories with their sub-categories in a panel under the
 * header, with account, wishlist and order tracking below. The button, Escape,
 * choosing a link or a tap outside closes it; the page behind is dimmed, and
 * that tap never opens what is under the finger (EC-334).
 */
export default function ShopMenu({ links }: { links: NavLink[] }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const [lastPath, setLastPath] = useState(pathname)
  // Close when the page changes.
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        button.current?.focus()
      }
    }
    // A tap on the announcement or an empty part of the header. The dimmed page has its own handler.
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false)
    }
    // From 1024 px the categories are in the header, so the menu (and the dimming) goes.
    const wide = window.matchMedia("(min-width: 1024px)")
    const onWide = () => wide.matches && setOpen(false)
    document.addEventListener("keydown", onKey)
    document.addEventListener("click", onClick)
    wide.addEventListener("change", onWide)
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("click", onClick)
      wide.removeEventListener("change", onWide)
      document.body.style.overflow = ""
    }
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={open ? "Close menu" : "Menu"}
        aria-expanded={open}
        aria-controls="shop-menu"
        onClick={() => setOpen(!open)}
        className="-ml-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        <Icon name={open ? "close" : "menu"} size={22} />
      </button>
      {open && <div aria-hidden="true" data-testid="shop-menu-backdrop" onClick={() => setOpen(false)} className="absolute inset-x-0 top-full z-30 h-[100dvh] bg-ink/30" />}
      {open && (
        <nav ref={panel} id="shop-menu" aria-label="Main" className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-64px)] overflow-y-auto border-y border-line bg-surface-100 px-4 pb-6 pt-2 shadow-overlay sm:px-8">
          {links.map((l) => (
            <div key={l.href} className="border-b border-line">
              <LocalizedClientLink href={l.href} onClick={() => setOpen(false)} className="flex min-h-[52px] items-center font-display text-[24px] font-semibold leading-[30px] text-ink">
                {l.label}
              </LocalizedClientLink>
              {!!l.children?.length && (
                <ul aria-label={l.label} className="grid grid-cols-2 gap-x-4 pb-3 sm:grid-cols-3">
                  {l.children.map((s) => (
                    <li key={s.href}>
                      <LocalizedClientLink href={s.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center text-body text-ink-muted">
                        {s.label}
                      </LocalizedClientLink>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          <div className="flex flex-wrap gap-6 pt-5">
            {[
              ["Account", "/account"],
              ["Wishlist", "/wishlist"],
              ["Track order", "/account/orders"],
            ].map(([label, href]) => (
              <LocalizedClientLink key={href} href={href} onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center text-label uppercase text-ink">
                {label}
              </LocalizedClientLink>
            ))}
          </div>
        </nav>
      )}
    </>
  )
}
