"use client"

import { useParams, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { useLoadingRouter } from "@modules/layout/components/page-loading"
import { Icon } from "@modules/ui"
import type { FilterGroup } from "./filters"

/*
 * Filter panel (board #145, design canvas "Listing"): a left column from
 * 1024 px, a full-height sheet below that. Each choice updates the URL right
 * away (state 1 of the page is the URL), resets to page 1, and shows as a
 * chip with "Clear all".
 */

function useFilterUrl(basePath: string) {
  const router = useLoadingRouter()
  const search = useSearchParams()
  const { countryCode } = useParams<{ countryCode: string }>()
  const go = (qs: URLSearchParams) => {
    qs.delete("page")
    router.push(`/${countryCode}${basePath}${qs.size ? `?${qs}` : ""}`)
  }
  const has = (key: string, value: string) => search.getAll(key).includes(value)
  const toggle = (key: string, value: string, single = false) => {
    const qs = new URLSearchParams(search.toString())
    const current = qs.getAll(key)
    qs.delete(key)
    const next = current.includes(value) ? current.filter((v) => v !== value) : single ? [value] : [...current, value]
    next.forEach((v) => qs.append(key, v))
    go(qs)
  }
  const clearAll = (keys: string[]) => {
    const qs = new URLSearchParams(search.toString())
    keys.forEach((k) => qs.delete(k))
    go(qs)
  }
  return { has, toggle, clearAll }
}

function Groups({ groups, basePath }: { groups: FilterGroup[]; basePath: string }) {
  const { has, toggle } = useFilterUrl(basePath)
  return (
    <>
      {groups.map((g) => (
        <fieldset key={g.key} className="flex flex-col gap-1 border-b border-line pb-5 pt-5 first:pt-0">
          <legend className="contents">
            <span className="block pb-2 text-label uppercase">{g.title}</span>
          </legend>
          {g.hint && <p className="pb-1 text-[12px] leading-[18px] text-ink-muted">{g.hint}</p>}
          {g.options.map((o) => {
            const key = g.key === "highlights" ? o.value : g.key
            const value = g.key === "highlights" ? "true" : o.value
            const on = has(key, value)
            return (
              <button
                key={o.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(key, value, g.key === "price" || g.key === "category")}
                className="flex min-h-10 items-center gap-2.5 text-left text-body-s text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
              >
                <span aria-hidden="true" className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center border ${on ? "border-ink bg-ink text-surface-100" : "border-line-strong bg-surface-0"}`}>
                  {on && <Icon name="check" size={14} />}
                </span>
                <span>{o.label}</span>
              </button>
            )
          })}
        </fieldset>
      ))}
    </>
  )
}

/** Desktop column. */
export function FilterAside({ groups, basePath }: { groups: FilterGroup[]; basePath: string }) {
  if (!groups.length) return null
  return (
    <aside aria-label="Filters" className="hidden w-[240px] shrink-0 lg:block">
      <Groups groups={groups} basePath={basePath} />
    </aside>
  )
}

/** Phone and tablet: "Filter (n)" opens a sheet; "Show N products" closes it. */
export function FilterSheetButton({ groups, basePath, active, count }: { groups: FilterGroup[]; basePath: string; active: number; count: number }) {
  const [open, setOpen] = useState(false)
  const close = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const { clearAll } = useFilterUrl(basePath)
  useEffect(() => {
    if (!open) return
    close.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    document.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
      opener.current?.focus()
    }
  }, [open])
  if (!groups.length) return null
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-11 items-center gap-2 border border-ink px-4 text-button uppercase text-ink lg:hidden"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        {active ? `Filter (${active})` : "Filter"}
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-ink/30 lg:hidden" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="flt-h" onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-[420px] flex-col bg-surface-100 shadow-overlay">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 id="flt-h" className="text-label uppercase">
                Filter
              </h2>
              <button ref={close} type="button" aria-label="Close filters" onClick={() => setOpen(false)} className="inline-flex h-11 w-11 items-center justify-center">
                <Icon name="close" size={22} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-5">
              <Groups groups={groups} basePath={basePath} />
            </div>
            <div className="flex gap-3 border-t border-line p-4">
              <button type="button" onClick={() => clearAll(groups.flatMap((g) => (g.key === "highlights" ? ["mikes_pick", "on_sale"] : [g.key])))} className="min-h-12 flex-1 border border-ink text-button uppercase text-ink">
                Clear all
              </button>
              <button type="button" onClick={() => setOpen(false)} className="min-h-12 flex-[2] bg-ink text-button uppercase text-surface-100">
                Show {count} {count === 1 ? "product" : "products"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/** Active filters as removable chips, with Clear all. */
export function ActiveChips({ chips, basePath }: { chips: { key: string; value: string; label: string }[]; basePath: string }) {
  const { toggle, clearAll } = useFilterUrl(basePath)
  if (!chips.length) return null
  return (
    <div className="flex flex-wrap items-center gap-2 pt-4">
      {chips.map((c) => (
        <button
          key={`${c.key}=${c.value}`}
          type="button"
          aria-label={`Remove filter ${c.label}`}
          onClick={() => toggle(c.key, c.value)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-ink px-3 text-body-s text-ink"
        >
          {c.label}
          <Icon name="close" size={14} />
        </button>
      ))}
      <button type="button" onClick={() => clearAll(Array.from(new Set(chips.map((c) => c.key))))} className="min-h-9 px-2 text-body-s underline underline-offset-2">
        Clear all
      </button>
    </div>
  )
}
