"use client"

import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { Icon } from "@modules/ui"

export type NavLink = { label: string; href: string }

/**
 * Phone and tablet menu (design canvas, Home at 393/820): a menu button that
 * opens the categories in a panel under the header, with account, wishlist
 * and order tracking below. Escape or choosing a link closes it.
 */
export default function ShopMenu({ links }: { links: NavLink[] }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const button = useRef<HTMLButtonElement>(null)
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
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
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
      {open && (
        <nav id="shop-menu" aria-label="Main" className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-64px)] overflow-y-auto border-y border-line bg-surface-100 px-4 pb-6 pt-2 shadow-overlay sm:px-8">
          {links.map((l) => (
            <LocalizedClientLink key={l.href} href={l.href} className="flex min-h-[52px] items-center border-b border-line font-display text-[24px] font-semibold leading-[30px] text-ink">
              {l.label}
            </LocalizedClientLink>
          ))}
          <div className="flex flex-wrap gap-6 pt-5">
            {[
              ["Account", "/account"],
              ["Wishlist", "/wishlist"],
              ["Track order", "/account/orders"],
            ].map(([label, href]) => (
              <LocalizedClientLink key={href} href={href} className="inline-flex min-h-11 items-center text-label uppercase text-ink">
                {label}
              </LocalizedClientLink>
            ))}
          </div>
        </nav>
      )}
    </>
  )
}
