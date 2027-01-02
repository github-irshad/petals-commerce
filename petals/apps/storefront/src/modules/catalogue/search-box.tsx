"use client"

import { useParams, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { useLoadingRouter } from "@modules/layout/components/page-loading"
import { Icon } from "@modules/ui"

/**
 * Search box (board #146): updates ?q= 400 ms after typing stops (debounced,
 * CLAUDE.md), keeps the category, drops other filters and the page.
 */
export default function SearchBox({ initial }: { initial: string }) {
  const router = useLoadingRouter()
  const search = useSearchParams()
  const { countryCode } = useParams<{ countryCode: string }>()
  const [q, setQ] = useState(initial)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const t = setTimeout(() => {
      const next = new URLSearchParams()
      const category = search.get("category")
      if (category) next.set("category", category)
      if (q.trim()) next.set("q", q.trim().slice(0, 80))
      router.replace(`/${countryCode}/search${next.size ? `?${next}` : ""}`)
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run on typing only
  }, [q])
  return (
    <form role="search" onSubmit={(e) => e.preventDefault()} className="pt-2">
      <label className="flex h-14 max-w-[640px] items-center gap-3 border border-ink bg-surface-0 px-4 focus-within:outline focus-within:outline-2 focus-within:outline-ink">
        <Icon name="search" size={20} />
        <span className="sr-only">Search products</span>
        <input
          type="search"
          autoFocus={!initial}
          value={q}
          maxLength={80}
          placeholder="Search products, brands, categories"
          onChange={(e) => setQ(e.target.value)}
          className="h-full w-full bg-transparent text-body-l text-ink outline-none placeholder:text-ink-muted"
        />
      </label>
    </form>
  )
}
