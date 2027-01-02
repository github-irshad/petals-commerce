"use client"

import { useParams, useSearchParams } from "next/navigation"
import { useLoadingRouter } from "@modules/layout/components/page-loading"

/** Sort control: changes ?sort= and goes back to the first page. */
export default function SortSelect({ basePath, value, options }: { basePath: string; value: string; options: [string, string][] }) {
  const router = useLoadingRouter()
  const search = useSearchParams()
  const { countryCode } = useParams<{ countryCode: string }>()
  return (
    <label className="flex items-center gap-2 text-body-s">
      <span className="hidden text-ink-muted sm:inline">Sort by</span>
      <select
        aria-label="Sort by"
        value={value}
        onChange={(e) => {
          const qs = new URLSearchParams(search.toString())
          qs.delete("page")
          if (e.target.value === "featured") qs.delete("sort")
          else qs.set("sort", e.target.value)
          router.push(`/${countryCode}${basePath}${qs.size ? `?${qs}` : ""}`)
        }}
        className="h-11 rounded-sm border border-line-strong bg-surface-0 px-3 text-body-s text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
      >
        {options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
}
