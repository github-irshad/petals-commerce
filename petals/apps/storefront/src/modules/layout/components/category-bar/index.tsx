"use client"

import { usePathname } from "next/navigation"
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import type { NavLink } from "@modules/layout/components/shop-menu"
import { Icon } from "@modules/ui"

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"

/**
 * The main categories in the top bar (EC-334). The name opens the category's
 * page; its sub-categories drop down on hover, or with the arrow button for
 * keyboard and touch. Escape, a click outside or leaving closes the list.
 * Only as many as fit beside the logo show; the rest are in the footer.
 */
export default function CategoryBar({ links, className }: { links: NavLink[]; className?: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const pathname = usePathname()
  const [lastPath, setLastPath] = useState(pathname)
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(null)
  }
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !bar.current?.contains(e.target as Node) && setOpen(null)
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])
  // How many links fit; null until measured, when the bar cuts off instead of running over the logo.
  const [fits, setFits] = useState<number | null>(null)
  useLayoutEffect(() => {
    const nav = bar.current
    if (!nav) return
    const measure = () => {
      if (!nav.clientWidth) return
      const gap = parseFloat(getComputedStyle(nav).columnGap) || 0
      let end = -gap
      const over = Array.from(nav.children).findIndex((item) => (end += gap + item.getBoundingClientRect().width) > nav.clientWidth)
      setFits(over < 0 ? nav.children.length : over)
    }
    measure()
    // Also when the web font arrives and the words change width.
    const observer = new ResizeObserver(measure)
    for (const el of [nav, ...Array.from(nav.children)]) observer.observe(el)
    return () => observer.disconnect()
  }, [links])
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || !open) return
    e.currentTarget.querySelector<HTMLButtonElement>("button")?.focus()
    setOpen(null)
  }

  return (
    <nav ref={bar} aria-label="Main" className={`${className ?? ""} ${fits === null ? "overflow-x-clip" : ""}`}>
      {links.map((l, i) => {
        const shown = open === l.href
        const id = `menu-${l.href.split("/").pop()}`
        return (
          <div
            key={l.href}
            // Out of the row but still there to measure.
            className={`${fits !== null && i >= fits ? "invisible absolute" : "relative"} flex shrink-0 items-center`}
            onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(l.children?.length ? l.href : null)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(null)}
            // Tab to somewhere else. Only this list: a click in another one first takes the focus from here.
            onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen((now) => (now === l.href ? null : now))}
            onKeyDown={onKeyDown}
          >
            <LocalizedClientLink href={l.href} onClick={() => setOpen(null)} className={`whitespace-nowrap py-1.5 text-label uppercase text-ink underline-offset-4 hover:underline ${FOCUS}`}>
              {l.label}
            </LocalizedClientLink>
            {!!l.children?.length && (
              <>
                {/* With a mouse the list is already open on hover, so a click must not close it again. */}
                <button
                  type="button"
                  aria-label={`${l.label} categories`}
                  aria-expanded={shown}
                  aria-controls={id}
                  onPointerDown={(e) => e.currentTarget.setAttribute("data-pointer", e.pointerType)}
                  onClick={(e) => {
                    const mouse = e.detail > 0 && e.currentTarget.getAttribute("data-pointer") === "mouse"
                    setOpen(shown && !mouse ? null : l.href)
                  }}
                  className={`-my-2 inline-flex h-11 w-7 items-center justify-center text-ink ${FOCUS}`}
                >
                  <Icon name="chevron-down" size={14} className={shown ? "rotate-180" : undefined} />
                </button>
                {shown && (
                  <div id={id} className="absolute -left-4 top-full z-40 pt-[22px]">
                    <ul className="min-w-[200px] border border-line bg-surface-100 py-2 shadow-overlay">
                      {l.children.map((s) => (
                        <li key={s.href}>
                          <LocalizedClientLink href={s.href} onClick={() => setOpen(null)} className={`flex min-h-11 items-center whitespace-nowrap px-4 text-body text-ink hover:bg-surface-200 ${FOCUS}`}>
                            {s.label}
                          </LocalizedClientLink>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )
      })}
    </nav>
  )
}
